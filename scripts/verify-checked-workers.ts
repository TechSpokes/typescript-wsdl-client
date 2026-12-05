import assert from 'node:assert/strict';
import {once} from 'node:events';
import {cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {text} from 'node:stream/consumers';
import {pathToFileURL} from 'node:url';
import {SaxesParser} from 'saxes';
import {compareSoap12, compareWorkerMtls} from './lib/packed-workers-soap12.js';
import {compareResponseBranches} from './lib/packed-workers-branches.js';
import {compareStreaming} from './lib/packed-workers-streaming.js';
import {compareCheckedWorkerStream} from './lib/packed-workers-checked-stream.js';
import {startPackedWorker} from './lib/packed-workerd.js';
import {runOwnedNode} from '../test/helpers/ownedNodeProcess.js';

const root = process.cwd();
const archiveRoot = path.resolve('tmp/verification');
const npmCli = process.env.npm_execpath;
assert(npmCli, 'Run npm run verify:workers');
const temporary = await realpath(tmpdir());
const consumer = await mkdtemp(path.join(temporary, 'wsdl-workers-'));
await mkdir(archiveRoot, {recursive: true});
const archive = await mkdtemp(path.join(archiveRoot, 'run-workers-'));
const env: NodeJS.ProcessEnv = {...process.env, NODE_USE_SYSTEM_CA: '1', npm_config_cache: path.resolve('tmp/cache/npm'),
  WRANGLER_SEND_METRICS: 'false', WRANGLER_LOG_PATH: path.join(archive, 'wrangler.log'), XDG_CONFIG_HOME: path.join(archive, 'config')};
delete env.NODE_PATH;
const run = (args: string[], cwd: string) => runOwnedNode(args, {cwd, env, timeoutMs: 240_000});
const operations = ['GetForecast', 'GetOutlook', 'GetHistory'];
const soap = 'http://schemas.xmlsoap.org/soap/envelope/', forecast = 'urn:checked:forecast';
const fastify = path.join(consumer, 'fastify'), worker = path.join(consumer, 'worker');

async function prepareTrial(): Promise<import('./lib/packed-workerd.js').PackedTrial> {
  const packed = await run([npmCli!, 'pack', '--json', '--ignore-scripts', '--pack-destination', archive], root);
  const [{filename}] = JSON.parse(packed.stdout) as [{filename: string}];
  const tarball = path.join(archive, filename);
  console.log('Installing packed candidate ' + filename);
  const bootstrap = path.join(consumer, 'tools');
  await mkdir(bootstrap);
  await writeFile(path.join(bootstrap, 'package.json'), '{"name":"installed-workers-trial","private":true,"type":"module"}');
  const install = ['install', '--no-audit', '--no-fund', '--prefer-offline', tarball];
  await run([npmCli!, ...install], bootstrap);
  const cli = path.join(bootstrap, 'node_modules/@techspokes/typescript-wsdl-client/dist/cli.js');
  return {root, consumer, cli, tarball, npmCli: npmCli!, run};
}

async function buildConsumers({cli, tarball}: import('./lib/packed-workerd.js').PackedTrial) {
  const install = ['install', '--no-audit', '--no-fund', '--prefer-offline', tarball];
  const input = path.join(consumer, 'input');
  await cp(path.join(root, 'test/fixtures/workers'), input, {recursive: true});
  const choices = path.join(consumer, 'checked.json');
  await writeFile(choices, JSON.stringify({httpResponseHeaders: ['x-forecast-id']}));
  for (const project of [fastify, worker]) {
    const args = ['--model', 'checked-components-v1', '--checked-config', choices, '--wsdl-source', path.join(input, 'forecast-service.wsdl'),
      '--client-dir', path.join(project, 'client'), '--openapi-file', path.join(project, 'openapi.json'),
      '--gateway-dir', path.join(project, 'gateway'), '--gateway-service-name', 'weather', '--gateway-version-prefix', 'v1',
      '--init-app', '--app-dir', project];
    await run([cli, 'pipeline', ...args, ...(project === worker ? ['--gateway-target', 'cloudflare-workers', '--app-port', '3030'] : [])], consumer);
    if (project === worker) {
      const http = args.slice(0, args.indexOf('--init-app'));
      const target = ['--gateway-target', 'cloudflare-workers'];
      const settingsFile = path.join(project, 'worker-settings.json');
      const settings = async () => JSON.parse(await readFile(settingsFile, 'utf8')) as Record<string, unknown>;
      assert.deepEqual((await settings()).dev, {port: 3030});
      assert.deepEqual((await settings()).compatibility_flags, ['nodejs_compat']);
      await assert.rejects(run([cli, 'pipeline', ...http, ...target, '--app-port', '3030'], consumer), /Use --init-app/);
      await run([cli, 'gateway', ...http, ...target], consumer);
      await run([cli, 'app', ...http, ...target, '--app-dir', project, '--force', '--host', '127.0.0.1'], consumer);
      const custom = await settings();
      assert.deepEqual(custom.dev, {ip: '127.0.0.1'});
      await writeFile(path.join(project, 'included.asset'), 'consumer data');
      await writeFile(path.join(project, 'excluded.asset'), 'outside module inventory');
      await writeFile(settingsFile, JSON.stringify({...custom, rules: [{type: 'Data', globs: ['included.asset'], fallthrough: false}]}));
    }
    await run([npmCli!, ...install], project);
    const alternate = project === worker ? 'fastify' : 'cloudflare-workers';
    const plugin = path.join(project, 'gateway/plugin.ts');
    const before = await readFile(plugin);
    await assert.rejects(run([cli, 'pipeline', ...args, '--gateway-target', alternate], consumer), /other checked gateway target/);
    assert.deepEqual(await readFile(plugin), before);
    console.log('Generated and installed ' + path.basename(project));
  }
  // The byte snapshots are now the only WSDLs available to either host.
  await rm(input, {recursive: true});
  await run([npmCli!, 'run', 'build'], fastify);
  await run([npmCli!, 'run', 'typecheck'], worker);
  const built = await run([npmCli!, 'run', 'build'], worker);
  console.log(built.stdout.split(/\r?\n/).filter(line => /Total Upload/.test(line)).join('\n'));
}

function elements(xml: string): string[] {
  const result: string[] = [];
  const parser = new SaxesParser({xmlns: true});
  parser.on('opentag', tag => {result.push('{' + tag.uri + '}' + tag.local);});
  parser.on('text', value => {if (value.trim()) result.push(value);});
  parser.write(xml).close();
  return result;
}

async function compareHosts() {
  const bundle = path.join(worker, 'dist');
  const fromWorker = createRequire(path.join(worker, 'package.json'));
  const expectedFiles = ['client/source-resources.json', 'openapi.json', 'included.asset',
    ...['forecast-service.wsdl', 'forecast-operations.wsdl', 'import-forecast-types.xsd'].map(name => 'client/source/files/' + name),
    ...operations.map((_, i) => 'client/operations/' + i + '/contract.json')];
  const files = (await readdir(bundle, {recursive: true, withFileTypes: true})).filter(file => file.isFile())
    .map(file => path.relative(bundle, path.join(file.parentPath, file.name)).split(path.sep).join('/'));
  assert.deepEqual(files.filter(file => !['worker.js', 'worker.js.map', 'README.md'].includes(file)).sort(), expectedFiles.sort());
  const version = await run([fromWorker.resolve('workerd/bin/workerd'), '--version'], worker);
  console.log(version.stdout.trim());
  const calls: {action: string | string[] | undefined; path: string | undefined; method: string | undefined; elements: string[]}[] = [];
  let receiveError: unknown;
  const origin = createServer((request, response) => {
    void text(request).then(xml => {
      const observed = elements(xml);
      calls.push({action: request.headers.soapaction, method: request.method, path: request.url, elements: observed});
      const operation = operations.find(name => request.headers.soapaction === '"urn:checked:' + name + '"');
      assert(operation, 'Unexpected SOAPAction');
      const fault = observed.includes('FaultCity');
      const reports = observed.includes('Stations')
        ? '<f:report id="A"><f:station>North</f:station></f:report><f:report id="B" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:nil="true"/>'
        : '';
      const payload = fault
        ? '<s:Fault><faultcode>s:Server</faultcode><faultstring>Unknown city</faultstring><detail><f:ForecastFault><f:code>' +
          operation + '</f:code><f:message>No forecast</f:message></f:ForecastFault></detail></s:Fault>'
        : '<f:' + operation + 'Response><f:city>Paris</f:city><f:temperature>' + (operations.indexOf(operation) + 10) +
          '</f:temperature><f:complete>true</f:complete>' + reports + '</f:' + operation + 'Response>';
      response.writeHead(fault ? 500 : 200, {'Content-Type': 'text/xml; charset=utf-8', 'x-forecast-id': operation});
      response.end('<s:Envelope xmlns:s="' + soap + '" xmlns:f="' + forecast + '"><s:Body>' + payload +
        (observed.includes('Malformed') ? '</s:Envelope>' : '</s:Body></s:Envelope>'));
    }).catch(error => {receiveError = error; response.writeHead(500).end();});
  });
  origin.listen(0, '127.0.0.1');
  await once(origin, 'listening');
  const address = origin.address();
  assert(address && typeof address !== 'string');
  const endpoint = 'http://127.0.0.1:' + address.port + '/forecast';
  let app: import('fastify').FastifyInstance | undefined;
  let runtime: Awaited<ReturnType<typeof startPackedWorker>> | undefined;
  try {
    const {buildServer} = await import(pathToFileURL(path.join(fastify, 'dist/server.js')).href) as {
      buildServer(options: {endpoint: string; bodyLimit?: number}): Promise<import('fastify').FastifyInstance>;
    };
    app = await buildServer({endpoint});
    const nodeUrl = await app.listen({host: '127.0.0.1', port: 0});
    runtime = await startPackedWorker(worker, endpoint);
    const hosts = [nodeUrl, await runtime.ready];
    const request = async (base: URL | string, route: string, input?: unknown) => {
      const response = await fetch(new URL(route, base), {signal: AbortSignal.timeout(15_000),
        ...(input === undefined ? {} : {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(input)})});
      return {status: response.status, type: response.headers.get('content-type'), upstream: response.headers.get('x-wsdl-tsc-upstream-status'),
        forecastId: response.headers.get('x-wsdl-tsc-upstream-header-x-forecast-id'), body: await response.json() as unknown};
    };
    const docs = await Promise.all(hosts.map(host => request(host, '/openapi.json')));
    assert.equal(docs[0]!.status, 200);
    assert.deepEqual(docs[0]!.body, docs[1]!.body);
    assert.deepEqual(Object.keys((docs[0]!.body as {paths: object}).paths).sort(), operations.map(op => '/v1/weather/' + op).sort());
    for (const [index, operation] of operations.entries()) {
      const route = '/v1/weather/' + operation;
      for (const fault of [false, true]) {
        const city = fault ? 'FaultCity' : 'Paris';
        const expected = {status: fault ? 502 : 200, upstream: fault ? '500' : '200', forecastId: operation,
          type: 'application/json', body: fault
          ? {fault: {name: 'ForecastError', code: {namespace: soap, local: 'Server'}, string: 'Unknown city'}, value: {code: operation, message: 'No forecast'}}
          : {city: 'Paris', temperature: [index + 10], complete: true, report: []}};
        const before = calls.length;
        const [nodeResult, workerResult] = await Promise.all(hosts.map(host => request(host, route, {city, days: 2})));
        assert.deepEqual(nodeResult, expected, 'Fastify ' + route);
        assert.deepEqual(workerResult, nodeResult, 'workerd ' + route);
        assert.ifError(receiveError);
        const wire = {method: 'POST', path: '/forecast', action: '"urn:checked:' + operation + '"', elements: [
          '{' + soap + '}Envelope', '{' + soap + '}Body', '{' + forecast + '}' + operation, '{' + forecast + '}city', city, '{' + forecast + '}days', '2']};
        assert.deepEqual(calls.slice(before), [wire, wire]);
        console.log(operation + ' ' + (fault ? 'declared fault' : 'success') + ' matched HTTP ' + expected.status);
      }
    }
    for (const city of ['Stations', 'Malformed']) {
      const before = calls.length;
      const [control, candidate] = await Promise.all(hosts.map(host => request(host, '/v1/weather/GetForecast', {city, days: 2})));
      assert.deepEqual(candidate, control);
      assert.equal(control!.upstream, '200');
      assert.equal(control!.forecastId, 'GetForecast');
      if (city === 'Stations') {
        assert.equal(control!.status, 200);
        assert.deepEqual(control!.body, {city: 'Paris', temperature: [10], complete: true,
          report: [{id: 'A', station: 'North'}, {id: 'B', $nil: true}]});
      } else {
        assert.equal(control!.status, 502);
        assert.match(control!.type ?? '', /^application\/json/);
        assert.deepEqual(control!.body, {kind: 'xml-invalid', rule: 'Malformed XML or unresolved entity reference'});
      }
      assert.ifError(receiveError);
      assert.deepEqual(calls.slice(before).map(call => call.elements.includes(city)), [true, true]);
    }
    console.log('Both hosts preserved nested, repeated and nil records and returned the same checked error for malformed XML.');
    const before = calls.length;
    for (const host of hosts) assert.equal((await request(host, '/v1/weather/GetForecast', {city: 'Paris', days: 8})).status, 400);
    assert.equal(calls.length, before);
    console.log('Imported Days facet rejected before dispatch on both hosts. Verified ' + calls.length + ' SOAP calls.');
    const city = 'x'.repeat(2 * 1024 * 1024), large = {city, days: 2};
    const route = '/v1/weather/GetForecast';
    // Exercise Fastify's early parser refusal without racing the client still uploading the rejected body.
    assert.equal((await app.inject({method: 'POST', url: route, payload: large})).statusCode, 413);
    assert.equal(calls.length, before);
    await app.close();
    app = await buildServer({endpoint, bodyLimit: Buffer.byteLength(JSON.stringify(large))});
    const configuredNode = await app.listen({host: '127.0.0.1', port: 0});
    for (const host of [configuredNode, await runtime.ready]) {
      const result = await request(host, route, large);
      assert.equal(result.status, 200);
      assert.deepEqual(result.body, {city: 'Paris', temperature: [10], complete: true, report: []});
      assert.ifError(receiveError);
      assert(calls.at(-1)?.elements.includes(city), 'Origin must receive the complete 2 MiB city field');
    }
    assert.equal(calls.length, before + 2);
    console.log('A 2 MiB field reached the SOAP origin through the stock Worker and Fastify with an explicit bodyLimit.');
  } finally {
    try {await runtime?.dispose();} finally {
      try {await app?.close();} finally {
        origin.closeAllConnections();
        await new Promise<void>((resolve, reject) => origin.close(error => error ? reject(error) : resolve()));
      }
    }
  }
}

try {
  const trial = await prepareTrial();
  await compareCheckedWorkerStream(trial);
  if (!process.argv.includes('--checked-stream-only')) {
    await buildConsumers(trial);
    await compareWorkerMtls(trial);
    await compareHosts();
    await compareSoap12(trial);
    await compareResponseBranches(trial);
    if (!process.argv.includes('--checked-only')) await compareStreaming(trial);
  }
  assert.equal(path.dirname(consumer), temporary);
  assert.equal(path.dirname(archive), archiveRoot);
  await rm(consumer, {recursive: true, maxRetries: 5, retryDelay: 100});
  await rm(archive, {recursive: true, maxRetries: 5, retryDelay: 100});
} catch (error) {
  console.error('Retained consumer ' + consumer + ' and archive ' + archive);
  throw error;
}
