import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import path from 'node:path';
import {text} from 'node:stream/consumers';
import {Ajv} from 'ajv';
import {SaxesParser} from 'saxes';
import {runGenerationPipeline} from '../../src/pipeline.js';

const root = path.resolve(import.meta.dirname, '../..');
const verificationRoot = path.join(root, 'tmp/verification');
const npmCli = process.env.npm_execpath;
assert(npmCli, 'Run with npm exec -- tsx research/workerd/verify.ts');
const compatibilityDate = '2026-12-01';
const route = '/v1/forecast/GetForecast';
const soapNamespace = 'http://schemas.xmlsoap.org/soap/envelope/';
const forecastNamespace = 'urn:checked:forecast';
const dataModules = ['client/operations/0/contract.json', 'client/source/files/checked-forecast.wsdl'];

await mkdir(verificationRoot, {recursive: true});
const run = await mkdtemp(path.join(verificationRoot, 'run-workerd-'));
const project = path.join(run, 'project');
const bundle = path.join(run, 'bundle');
const tooling = path.join(run, 'tooling');
const log = path.join(run, 'wrangler.log');

function node(args: string[]): void {
  const command = spawnSync(process.execPath, args, {cwd: root, stdio: 'inherit', timeout: 180_000,
    env: {...process.env, NODE_USE_SYSTEM_CA: '1', WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG_PATH: log,
      XDG_CONFIG_HOME: path.join(run, 'config')}});
  if (command.error) throw command.error;
  assert.equal(command.status, 0, `Failed: ${args.slice(0, 3).join(' ')}`);
}

function projectFile(file: string, contents: string | object): Promise<void> {
  return writeFile(path.join(project, file), typeof contents === 'string' ? contents : JSON.stringify(contents, null, 2));
}

function workerdImport(file: string): string {
  return path.relative(project, path.join(root, file)).split(path.sep).join('/');
}

function requestElements(xml: string): {name: string; depth: number; value: string}[] {
  const elements: {name: string; depth: number; value: string}[] = [];
  const stack: typeof elements = [];
  const parser = new SaxesParser({xmlns: true});
  parser.on('opentag', ({uri, local}) => {
    const element = {name: `{${uri}}${local}`, depth: stack.length, value: ''};
    stack.push(element);
    elements.push(element);
  });
  parser.on('text', value => {if (stack.length) stack[stack.length - 1]!.value += value;});
  parser.on('closetag', () => {stack.pop();});
  parser.write(xml).close();
  return elements;
}

async function roundTrip(): Promise<void> {
  const requireTool = createRequire(path.join(tooling, 'package.json'));
  const {Miniflare, convertV4MiniflareOptions} = requireTool('miniflare') as {
    Miniflare: new (options: unknown) => {ready: Promise<URL>; dispose(): Promise<void>};
    convertV4MiniflareOptions(options: object): unknown;
  };
  node([npmCli!, '--prefix', tooling, 'exec', '--offline', '--', 'workerd', '--version']);
  const soapRequests: Awaited<ReturnType<typeof observeSoap>>[] = [];
  let malformed = false;
  let receiveError: unknown;
  async function observeSoap(request: import('node:http').IncomingMessage) {
    return {method: request.method, path: request.url, action: request.headers.soapaction,
      contentType: request.headers['content-type'], elements: requestElements(await text(request))};
  }
  const origin = createServer((request, response) => {
    void observeSoap(request).then(observed => {
      soapRequests.push(observed);
      response.writeHead(200, {'Content-Type': 'text/xml; charset=utf-8'}).end(
        `<s:Envelope xmlns:s="${soapNamespace}"><s:Body><f:GetForecastResponse xmlns:f="${forecastNamespace}">` +
        `<f:city>Paris</f:city><f:temperature>${malformed ? 'not-an-int' : '7'}</f:temperature>` +
        '<f:temperature>-2</f:temperature><f:complete>true</f:complete></f:GetForecastResponse></s:Body></s:Envelope>',
      );
    }).catch(error => {receiveError = error; response.writeHead(500).end();});
  });
  origin.listen(0, '127.0.0.1');
  await once(origin, 'listening');
  const address = origin.address();
  assert(address && typeof address !== 'string');
  let runtime: InstanceType<typeof Miniflare> | undefined;
  try {
    runtime = new Miniflare(convertV4MiniflareOptions({
      host: '127.0.0.1', port: 0, cf: false, compatibilityDate, modulesRoot: bundle,
      modules: [{type: 'ESModule', path: path.join(bundle, 'worker.js')},
        ...dataModules.map(file => ({type: 'Data', path: path.join(bundle, file)}))],
      bindings: {SOAP_ENDPOINT: `http://127.0.0.1:${address.port}/forecast`},
    }));
    const url = new URL(route, await runtime.ready);
    async function post(payload: object): Promise<{status: number; body: unknown}> {
      const response = await fetch(url, {method: 'POST', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload), signal: AbortSignal.timeout(8000)});
      return {status: response.status, body: await response.json() as unknown};
    }

    const input = {city: 'Paris', days: 2};
    const expectedSoap = {method: 'POST', path: '/forecast', action: '"urn:checked:GetForecast"', contentType: 'text/xml; charset=utf-8',
      elements: [{name: `{${soapNamespace}}Envelope`, depth: 0, value: ''}, {name: `{${soapNamespace}}Body`, depth: 1, value: ''},
        {name: `{${forecastNamespace}}GetForecast`, depth: 2, value: ''}, {name: `{${forecastNamespace}}city`, depth: 3, value: 'Paris'},
        {name: `{${forecastNamespace}}days`, depth: 3, value: '2'}]};

    const success = await post(input);
    assert.ifError(receiveError);
    assert.deepEqual(soapRequests, [expectedSoap]);
    assert.deepEqual(success, {status: 200, body: {city: 'Paris', temperature: [7, -2], complete: true}});
    console.log(`REST ${route} -> SOAP ${expectedSoap.path} (${expectedSoap.action}) -> ${success.status} ${JSON.stringify(success.body)}`);

    assert.deepEqual(await post({...input, days: '2'}), {status: 400, body: {kind: 'invalid-request'}});
    assert.equal(soapRequests.length, 1);
    console.log('Invalid REST input returned 400 with zero additional SOAP calls.');

    malformed = true;
    const refused = await post(input);
    assert.ifError(receiveError);
    assert.deepEqual(soapRequests, [expectedSoap, expectedSoap]);
    assert.deepEqual(refused, {status: 502, body: {kind: 'scalar-invalid'}});
    console.log('Schema-invalid SOAP response returned 502.');
  } finally {
    try {await runtime?.dispose();} finally {
      origin.closeAllConnections();
      await new Promise<void>((resolve, reject) => origin.close(error => error ? reject(error) : resolve()));
    }
  }
}

try {
  node([npmCli, 'install', '--prefix', tooling, '--no-save', '--no-package-lock', '--no-audit', '--no-fund',
    '--cache', path.join(root, 'tmp/cache/npm'), 'wrangler@4.171.0']);
  await runGenerationPipeline({model: 'checked-components-v1', wsdl: path.join(root, 'docs/examples/checked-forecast.wsdl'),
    clientOutDir: path.join(project, 'client'), openapi: {outFile: path.join(project, 'openapi.json')},
    gateway: {outDir: path.join(project, 'gateway'), serviceSlug: 'forecast', versionSlug: 'v1'}, app: {appDir: project}});

  const standaloneCode: typeof import('ajv/dist/standalone/index.js').default = createRequire(import.meta.url)('ajv/dist/standalone');
  const ajv = new Ajv({coerceTypes: false, useDefaults: false, removeAdditional: false, ownProperties: true,
    strict: true, allErrors: true, code: {source: true, esm: true}});
  const schemas = JSON.parse(await readFile(path.join(project, 'gateway/routes/0/schemas.json'), 'utf8')) as Record<'request' | 'response', object>;
  ajv.addSchema(schemas.request, 'forecast-request');
  ajv.addSchema(schemas.response, 'forecast-response');
  await projectFile('validators.mjs', standaloneCode(ajv, {validateRequest: 'forecast-request', validateResponse: 'forecast-response'}));
  await projectFile('validators.d.mts', 'export function validateRequest(input: unknown): boolean;\nexport function validateResponse(input: unknown): boolean;\n');
  const workerSource = await readFile(new URL('./worker.tpl.txt', import.meta.url), 'utf8');
  await projectFile('worker.ts', workerSource.replace('__CHECKED_RUNTIME__', workerdImport('src/client/checkedDirectRuntime.js')));
  await projectFile('wrangler.jsonc', {name: 'checked-forecast-poc', main: 'worker.ts', compatibility_date: compatibilityDate,
    find_additional_modules: true, upload_source_maps: true, vars: {SOAP_ENDPOINT: 'http://127.0.0.1:1/forecast'},
    rules: [{type: 'Data', globs: dataModules, fallthrough: true}],
    // @why Keep Axios's HTTP adapter so node-soap retains the checked path's byte-oriented response contract.
    alias: {axios: workerdImport('node_modules/axios/dist/node/axios.cjs')}});
  await projectFile('tsconfig.workerd.json', {extends: './tsconfig.json', include: [], files: ['worker.ts', 'worker-configuration.d.ts'],
    compilerOptions: {noEmit: true, rootDir: root, paths: {'@techspokes/typescript-wsdl-client': [path.join(root, 'src/index.ts')]}}});

  const wrangler = path.join(tooling, 'node_modules/wrangler/bin/wrangler.js');
  const config = path.join(project, 'wrangler.jsonc');
  node([wrangler, 'types', '--config', config, '--strict-vars', 'false', path.join(project, 'worker-configuration.d.ts')]);
  node([path.join(root, 'node_modules/typescript/bin/tsc'), '-p', path.join(project, 'tsconfig.workerd.json')]);
  node([wrangler, 'deploy', '--dry-run', '--config', config, '--outdir', bundle]);
  await roundTrip();
  assert.equal(path.dirname(run), verificationRoot);
  await rm(run, {recursive: true});
} catch (error) {
  console.error(`Workerd verification artifacts retained at ${run}`);
  throw error;
}
