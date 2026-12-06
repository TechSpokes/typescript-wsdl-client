import {verificationPath} from "../helpers/verificationPath.js";
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {request as httpRequest} from 'node:http';
import {pathToFileURL} from 'node:url';
import Fastify, {type FastifyPluginAsync} from 'fastify';
import ts from 'typescript';
import {selectComponentOperation} from '../../src/compiler/directOperation.js';
import {createComponentSourceCapsule, reconstructComponentSourceCapsule} from '../../src/compiler/directSourceCapsule.js';
import type {ReconstructedComponentSource} from '../../src/compiler/directSourceCapsule.js';
import {generateComponentClient, writeComponentServiceClient, writeDirectClient} from '../../src/client/generateDirectClient.js';
import {generateComponentGateway, generateComponentServiceGateway} from '../../src/gateway/generateCheckedGateway.js';

// @constraints Deliberately dishonest runtime checks the HTTP response defense independently of SOAP validation.
const runtime = vi.hoisted(() => ({version: 'checked-component-soap11-runtime-v1', execute: vi.fn()}));
vi.mock('@techspokes/typescript-wsdl-client', () => ({checkedComponentRuntimeV3: runtime}));
vi.mock('@techspokes/typescript-wsdl-client/runtime/checked', async () => ({
  ...await import('../../src/client/checkedWorkerOptions.js'),
  checkedComponentRuntimeV3: runtime,
}));

const namespace = 'urn:checked:forecast';
const selection = {service: {namespace, local: 'ForecastService'}, port: 'ForecastPort'};
let scratch: string, expected: ReconstructedComponentSource;
let plugin: FastifyPluginAsync<{clientOptions: unknown}>;
beforeAll(async () => {
  await mkdir(verificationPath('tmp/test-generation'), {recursive: true});
  scratch = await mkdtemp(path.resolve(verificationPath('tmp/test-generation/checked-gateway-')));
  const file = path.resolve('test/conformance/fixtures/assessment/forecast.wsdl');
  const selected = await selectComponentOperation(file, {
    portType: {namespace, local: 'ForecastPortType'}, binding: {namespace, local: 'ForecastBinding'}, operation: 'GetForecast',
  }, {limits: {}, loading: {policy: {fileRoots: [path.dirname(file)]}}});
  if (selected.kind !== 'selected') throw new Error(selected.rule);
  const capsule = await createComponentSourceCapsule(selected.contract, selection);
  if (capsule.kind !== 'component-capsule') throw new Error(capsule.rule);
  const native = await reconstructComponentSourceCapsule(capsule.bytes, file, {limits: {}, loading: {policy: {fileRoots: [path.dirname(file)]}}});
  if (native.kind !== 'reconstructed-component') throw new Error(native.rule);
  expected = native;
  const client = await generateComponentClient(expected);
  if (client.kind !== 'generated-component-client') throw new Error(client.rule);
  await mkdir(path.join(scratch, 'client'));
  writeDirectClient(path.join(scratch, 'client/client.ts'), client);
  await generateComponentGateway(expected, {clientDir: path.join(scratch, 'client'), gatewayDir: path.join(scratch, 'gateway'),
    openapiFile: path.join(scratch, 'openapi.json'), routePath: '/v1/forecast/GetForecast'});
  plugin = (await import(pathToFileURL(path.join(scratch, 'gateway/plugin.ts')).href)).default;
});
afterAll(async () => {await rm(scratch, {recursive: true, force: true});});

async function app() {
  runtime.execute.mockReset();
  runtime.execute.mockResolvedValue({kind: 'soap-response', value: {city: '  A\r\nB  ', temperature: [-3, 0], complete: false},
    admitted: false, status: 200, responseBytes: new Uint8Array(), usage: {nodes: 0, work: 0}});
  const server = Fastify();
  // @constraints A host serializer strategy cannot replace checked response validation or remove members.
  server.setSerializerCompiler(() => () => '{"hostSerializer":"would lose values"}');
  server.post('/host', {schema: {body: {type: 'object', properties: {n: {type: 'integer'}, mode: {type: 'string', default: 'host'}}, additionalProperties: false}}},
    (request, reply) => reply.type('application/json').send(request.body));
  await server.register(plugin, {clientOptions: {localSource: 'not-used-by-the-dishonest-test-runtime', fileRoots: [], capsule: new Uint8Array(),
    soap: {...selection, endpoint: 'http://127.0.0.1:1/no-request', allowEndpoint: () => false}}});
  await server.ready();
  return server;
}

describe('native checked gateway lowering', () => {
  it('overrides only maxBytes when a buffered Worker binding is layered over caller XML limits', async () => {
    const root = path.join(scratch, 'worker-limits');
    const clientDir = path.join(root, 'client'), gatewayDir = path.join(root, 'gateway');
    await writeComponentServiceClient([expected], clientDir);
    await generateComponentServiceGateway([expected], {clientDir, gatewayDir, openapiFile: path.join(root, 'openapi.json'),
      basePath: '/v1/forecast', target: 'cloudflare-workers'});
    const {createRoutes} = await import(pathToFileURL(path.join(gatewayDir, 'plugin.ts')).href) as {
      createRoutes(capsules: Readonly<Record<string, Uint8Array>>): ReadonlyMap<string,
        (body: unknown, clientOptions: object, streamBinding?: unknown, bufferedBinding?: unknown) => Promise<Response>>;
    };
    const route = createRoutes({GetForecast: await readFile(path.join(clientDir, 'operations/0/contract.json'))}).get('/v1/forecast/GetForecast')!;
    const limits = Object.freeze({maxBytes: 4096, maxDepth: 8, maxNodes: 25, maxText: 512});
    const soap = {...selection, timeoutMs: 2000, limits};
    runtime.execute.mockReset();
    runtime.execute.mockResolvedValue({kind: 'soap-response', value: {city: 'A', temperature: [], complete: true},
      admitted: false, status: 200, responseBytes: new Uint8Array(), usage: {nodes: 0, work: 0}});

    const payload = {city: 'A', days: 1};
    const result = await route(payload, {soap}, undefined, {limits: {maxBytes: 2048}});
    expect(result.status).toBe(200);
    expect(runtime.execute.mock.lastCall?.[2]).toMatchObject({soap: {...soap, limits: {...limits, maxBytes: 2048}}});
    expect(limits.maxBytes).toBe(4096);

    const invalid = await route({city: 'A'}, {soap: {...selection, get limits() {
      throw new Error('SOAP settings were read before request validation');
    }}});
    expect(invalid.status).toBe(400);
    expect(runtime.execute).toHaveBeenCalledTimes(1);
  });

  it('typechecks selected and status-only publication with unchecked indexed access enabled', async () => {
    for (const headers of [[], ['x-ratelimit-limit', 'x-ratelimit-remaining']]) {
      const gatewayDir = path.join(scratch, `strict-headers-${headers.length}`);
      await generateComponentGateway(expected, {clientDir: path.join(scratch, 'client'), gatewayDir,
        openapiFile: path.join(gatewayDir, 'openapi.json'), routePath: '/headers', httpResponseHeaders: headers});
      const program = ts.createProgram([path.join(gatewayDir, 'plugin.ts')], {
        target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
        strict: true, noUncheckedIndexedAccess: true, exactOptionalPropertyTypes: true, skipLibCheck: true, noEmit: true,
      });
      expect(ts.getPreEmitDiagnostics(program).map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))).toEqual([]);
    }
  });
  it('rejects invalid publication names before creating artifact directories', async () => {
    for (const naming of [{httpResponseHeaders: ['a'], httpResponseHeaderNames: {a: 'Alt-Svc'}},
      {httpResponseHeaders: ['a'], httpResponseStatusHeaderName: 'X-Wsdl-Tsc-Upstream-Header-A'},
      {httpResponseHeaders: ['a'], httpResponseHeaderNames: {b: 'X-B'}}, {httpResponseStatusHeaderName: 'X-Status'}]) {
      const gatewayDir = path.join(scratch, 'must-not-write');
      await expect(generateComponentGateway(expected, {clientDir: path.join(scratch, 'client'), gatewayDir,
        openapiFile: path.join(gatewayDir, 'openapi.json'), routePath: '/headers', ...naming})).rejects.toThrow(TypeError);
      await expect(readFile(path.join(gatewayDir, 'plugin.ts'))).rejects.toMatchObject({code: 'ENOENT'});
    }
  });
  it('publishes prototype-like HTTP identities as own headers without changing object prototypes', async () => {
    const aliases = JSON.parse('{"__proto__":"X-Proto","constructor":"__proto__","prototype":"constructor","tostring":"prototype"}') as Record<string, string>;
    const opts = {clientDir: path.join(scratch, 'client'), gatewayDir: path.join(scratch, 'header-keys'),
      openapiFile: path.join(scratch, 'header-keys/openapi.json'), routePath: '/headers',
      httpResponseHeaders: Object.keys(aliases), httpResponseHeaderNames: aliases, httpResponseStatusHeaderName: 'ToString'};
    await generateComponentGateway(expected, opts);
    const before = await readFile(path.join(opts.gatewayDir, 'plugin.ts'), 'utf8');
    await generateComponentGateway(expected, {...opts, httpResponseHeaderNames: Object.fromEntries(Object.entries(aliases).reverse())});
    expect(await readFile(path.join(opts.gatewayDir, 'plugin.ts'), 'utf8')).toBe(before);
    const headerPlugin = (await import(pathToFileURL(path.join(opts.gatewayDir, 'plugin.ts')).href)).default as typeof plugin;
    const server = Fastify();
    runtime.execute.mockResolvedValue({kind: 'soap-response', value: {city: 'A', temperature: [], complete: true},
      admitted: false, status: 200, http: {status: 200, headers: JSON.parse('{"__proto__":["one"],"constructor":["two"],"prototype":["three"],"tostring":["four"]}')}});
    try {
      await server.register(headerPlugin, {clientOptions: {soap: selection}});
      const reply = await server.inject({method: 'POST', url: '/headers', payload: {city: 'A', days: 1}});
      expect(reply.statusCode).toBe(200);
      expect(reply.headers['x-proto']).toBe('one');
      expect(reply.raw.res.getHeader('__proto__')).toBe('two');
      expect(reply.headers.constructor).toBe('three'); expect(reply.headers.prototype).toBe('four'); expect(reply.headers.tostring).toBe('200');
      const address = await server.listen({host: '127.0.0.1', port: 0});
      const headers = await new Promise<string[]>((resolve, reject) => {
        const request = httpRequest(address + '/headers', {method: 'POST', headers: {'content-type': 'application/json'}}, response => {
          response.resume(); response.once('end', () => resolve(response.rawHeaders)); response.once('error', reject);
        });
        request.once('error', reject); request.end(JSON.stringify({city: 'A', days: 1}));
      });
      const emitted = new Map(Array.from({length: headers.length / 2}, (_, index) => [headers[index * 2]!.toLowerCase(), headers[index * 2 + 1]!]));
      expect(emitted.get('__proto__')).toBe('two'); expect(emitted.get('constructor')).toBe('three');
      expect(emitted.get('prototype')).toBe('four'); expect(emitted.get('tostring')).toBe('200');
      expect(Object.getPrototypeOf({})).toBe(Object.prototype);
    } finally {await server.close();}
  });
  it('emits deterministic OAS3.1.1 and separate draft07 exact scalar schemas', async () => {
    const before = await readFile(path.join(scratch, 'gateway/plugin.ts'), 'utf8');
    await generateComponentGateway(expected, {clientDir: path.join(scratch, 'client'), gatewayDir: path.join(scratch, 'gateway'),
      openapiFile: path.join(scratch, 'openapi.json'), routePath: '/v1/forecast/GetForecast'});
    expect(await readFile(path.join(scratch, 'gateway/plugin.ts'), 'utf8')).toBe(before);
    const doc = JSON.parse(await readFile(path.join(scratch, 'openapi.json'), 'utf8'));
    expect(doc.openapi).toBe('3.1.1');
    expect(doc['x-checked-model'].selection).toEqual({selector: expected.contract.selector, ...selection});
    const schemas = JSON.parse(await readFile(path.join(scratch, 'gateway/schemas.json'), 'utf8'));
    expect(schemas.fault.oneOf.at(-1)).toMatchObject({type: 'object', additionalProperties: false, required: ['fault'],
      properties: {fault: {required: ['version', 'code', 'string'], properties: {version: {const: '1.1'}}}}});
    const documented = doc.paths['/v1/forecast/GetForecast'].post.responses['502'].content['application/json'].schema;
    expect(documented.oneOf[0].oneOf).toContainEqual(schemas.fault.oneOf.at(-1));
    expect(schemas.request.$schema).toBe('http://json-schema.org/draft-07/schema#');
    expect(schemas.request.definitions.Request_Record_0.properties.days).toEqual({type: 'integer', minimum: -2147483648, maximum: 2147483647});
    expect(schemas.response.definitions.Response_Record_0.required).toEqual(['city', 'temperature', 'complete']);
    expect(schemas.response.definitions.Response_Record_0.properties.temperature).toEqual({type: 'array', items: {type: 'integer', minimum: -2147483648, maximum: 2147483647}, minItems: 0});
  });

  it('refuses serialized or copied native authority', async () => {
    const opts = {clientDir: scratch, gatewayDir: scratch, openapiFile: path.join(scratch, 'never.json'), routePath: '/forecast'};
    await expect(generateComponentGateway({...expected}, opts)).rejects.toThrow(TypeError);
    await expect(generateComponentGateway(JSON.parse(JSON.stringify(expected)) as ReconstructedComponentSource, opts)).rejects.toThrow(TypeError);
  });

  it('preserves legal prototype-like source names and accepts percent-encoded route segments', async () => {
    const file = path.join(scratch, 'prototype.wsdl');
    await writeFile(file, (await readFile('test/conformance/fixtures/assessment/forecast.wsdl', 'utf8')).replaceAll('name="city"', 'name="__proto__"'));
    const selected = await selectComponentOperation(file, expected.contract.selector, {limits: {}, loading: {policy: {fileRoots: [scratch]}}});
    if (selected.kind !== 'selected') throw new Error(selected.rule);
    const capsule = await createComponentSourceCapsule(selected.contract, selection);
    expect(capsule).toMatchObject({kind: 'component-capsule'});
    const result = await generateComponentGateway(expected, {clientDir: path.join(scratch, 'client'), gatewayDir: path.join(scratch, 'prototype/gateway'),
      openapiFile: path.join(scratch, 'prototype/openapi.json'), routePath: '/v1/forecast/%CE%A9'});
    expect(result.doc).toHaveProperty(['paths', '/v1/forecast/%CE%A9']);
    expect(await readFile(path.join(scratch, 'prototype/gateway/plugin.ts'), 'utf8')).toContain('export const schemas = JSON.parse(');
  });

  it('rejects invalid input without coercion, defaults, field removal or runtime calls', async () => {
    const server = await app();
    try {
      for (const value of [{city: 'A', days: '1'}, {city: 'A'}, {city: 'A', days: 1, extra: true}, {city: 'A', days: 2147483648},
        {city: 'A', days: 1.5}, {city: '\u0000', days: 1}, {city: '\ud800', days: 1}, {city: true, days: 1}]) {
        const original = JSON.stringify(value);
        expect((await server.inject({method: 'POST', url: '/v1/forecast/GetForecast', payload: value})).statusCode).toBe(400);
        expect(JSON.stringify(value)).toBe(original);
      }
      expect(runtime.execute).not.toHaveBeenCalled();
      const host = await server.inject({method: 'POST', url: '/host', payload: {n: '2', extra: 'remove'}});
      expect(host.json()).toEqual({n: 2, mode: 'host'});
    } finally {await server.close();}
  });

  it('preserves validated response bytes and independently rejects dishonest runtime success', async () => {
    const server = await app();
    try {
      const request = {city: 'Oslo', days: 2};
      const good = await server.inject({method: 'POST', url: '/v1/forecast/GetForecast', payload: request});
      expect(good.statusCode).toBe(200);
      expect(good.body).toBe(JSON.stringify({city: '  A\r\nB  ', temperature: [-3, 0], complete: false}));
      expect(runtime.execute.mock.calls[0][1]).toEqual(request);
      for (const value of [{city: 'A', temperature: [3], complete: 'false'}, {city: 'A', temperature: [3], complete: false, hidden: 1},
        {city: 'A', complete: true}, {city: 'A', temperature: [2147483648], complete: true}]) {
        runtime.execute.mockResolvedValueOnce({kind: 'soap-response', value, admitted: false, status: 200});
        const bad = await server.inject({method: 'POST', url: '/v1/forecast/GetForecast', payload: request});
        expect(bad.statusCode).toBe(502);
        expect(bad.json()).toEqual({kind: 'value-invalid', rule: 'http-response-shape'});
      }
    } finally {await server.close();}
  });

  it('serializes SOAP 1.1 protocol metadata at HTTP 502 and rejects invented detail values', async () => {
    const server = await app();
    const fault = {version: '1.1', code: {namespace: 'http://schemas.xmlsoap.org/soap/envelope/', local: 'Client'},
      string: 'Not implemented', actor: 'urn:owned:node'};
    const request = {method: 'POST' as const, url: '/v1/forecast/GetForecast', payload: {city: 'A', days: 1}};
    try {
      runtime.execute.mockResolvedValueOnce({kind: 'soap-fault', fault, admitted: false, status: 500});
      const response = await server.inject(request);
      expect(response.statusCode).toBe(502);
      expect(response.json()).toEqual({fault});
      runtime.execute.mockResolvedValueOnce({kind: 'soap-fault', fault, value: {}, admitted: false, status: 500});
      expect((await server.inject(request)).json()).toEqual({kind: 'value-invalid', rule: 'http-fault-shape'});
    } finally {await server.close();}
  });

  it('validates declared fault shape before preserving its values', async () => {
    const server = await app();
    try {
      const fault = {name: 'ForecastError', code: {namespace: 'http://schemas.xmlsoap.org/soap/envelope/', local: 'Server'}, string: 'Unavailable'};
      runtime.execute.mockResolvedValueOnce({kind: 'soap-fault', fault: {...fault, codeNode: {internal: 'must not cross HTTP boundary'}},
        value: {code: 'NO_DATA', message: 'Try later'}, admitted: false, status: 500});
      const result = await server.inject({method: 'POST', url: '/v1/forecast/GetForecast', payload: {city: 'A', days: 1}});
      expect(result.statusCode).toBe(502);
      expect(result.json()).toEqual({fault, value: {code: 'NO_DATA', message: 'Try later'}});
      runtime.execute.mockResolvedValueOnce({kind: 'soap-fault', fault: {...fault, name: 'Undeclared'}, value: {code: 'NO_DATA', message: 'Try later'}});
      expect((await server.inject({method: 'POST', url: '/v1/forecast/GetForecast', payload: {city: 'A', days: 1}})).json())
        .toEqual({kind: 'value-invalid', rule: 'http-fault-shape'});
    } finally {await server.close();}
  });
});
