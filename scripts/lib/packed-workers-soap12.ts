import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {copyFile, mkdir, readFile, writeFile} from 'node:fs/promises';
import {createServer, type RequestListener, type Server} from 'node:http';
import {createServer as createTlsServer} from 'node:https';
import path from 'node:path';
import {text} from 'node:stream/consumers';
import {pathToFileURL} from 'node:url';
import type {FastifyInstance} from 'fastify';
import {SaxesParser} from 'saxes';
import {buildProbe, startPackedWorker, type PackedTrial} from './packed-workerd.js';

const soap = 'http://www.w3.org/2003/05/soap-envelope', ns = 'urn:workers:exchange';
const headerId = JSON.stringify(['input', ns, 'SecuredInput', 'session', null]);

async function generate(trial: PackedTrial) {
  const wsdl = path.join(trial.consumer, 'exchange.wsdl');
  await copyFile(path.join(trial.root, 'test/fixtures/workers-soap12/service.wsdl'), wsdl);
  const choices = path.join(trial.consumer, 'exchange.json');
  await writeFile(choices, JSON.stringify({httpResponseHeaders: []}));
  const fastify = path.join(trial.consumer, 'fastify12'), worker = path.join(trial.consumer, 'worker12');
  for (const project of [fastify, worker]) {
    await mkdir(project, {recursive: true});
    await trial.run([trial.cli, 'pipeline', '--wsdl-source', wsdl, '--model', 'checked-components-v1', '--checked-config', choices,
      '--gateway-target', project === worker ? 'cloudflare-workers' : 'fastify', '--gateway-dir', 'gateway', '--client-dir', 'client',
      '--openapi-file', 'openapi.json', '--gateway-service-name', 'exchange', '--gateway-version-prefix', 'v1', '--init-app', '--app-dir', '.'], project);
    await trial.run([trial.npmCli, 'install', '--no-audit', '--no-fund', '--prefer-offline', trial.tarball], project);
    if (project === worker) await trial.run([trial.npmCli, 'run', 'typecheck'], project);
    await trial.run([trial.npmCli, 'run', 'build'], project);
  }
  await copyFile(path.join(trial.root, 'test/fixtures/workers-soap12/secured-entry.tpl.txt'), path.join(worker, 'secured-entry.ts'));
  const config = JSON.parse(await readFile(path.join(worker, '.checked-wrangler.json'), 'utf8')) as Record<string, unknown>;
  await writeFile(path.join(worker, 'secured-wrangler.json'), JSON.stringify({...config, main: 'secured-entry.ts'}));
  await buildProbe(trial, worker, 'secured-entry', 'secured-wrangler.json', 'secured-dist');
  return {fastify, worker};
}

async function listen(server: Server, protocol: string) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  return protocol + '://127.0.0.1:' + address.port + '/exchange';
}

async function post(host: URL | string, operation: string, value: string) {
  const res = await fetch(new URL('/v1/exchange/' + operation, host), {method: 'POST', headers: {'content-type': 'application/json'},
    body: JSON.stringify(value), signal: AbortSignal.timeout(15_000)});
  const body = await res.text();
  return {status: res.status, type: res.headers.get('content-type'), upstream: res.headers.get('x-wsdl-tsc-upstream-status'),
    body: body && res.headers.get('content-type')?.includes('application/json') ? JSON.parse(body) as unknown : body};
}

function readEnvelope(xml: string) {
  const elements: {name: string; parent?: string; text: string}[] = [], stack: typeof elements = [];
  const parser = new SaxesParser({xmlns: true});
  parser.on('opentag', tag => {
    const element = {name: '{' + tag.uri + '}' + tag.local, parent: stack.at(-1)?.name, text: ''};
    elements.push(element);
    stack.push(element);
  });
  parser.on('text', value => {if (stack.length) stack.at(-1)!.text += value;});
  parser.on('closetag', () => {stack.pop();});
  parser.write(xml).close();
  return elements;
}

/** Compares the unchanged generated hosts, with independent checks at the TLS and SOAP receiver. */
export async function compareSoap12(trial: PackedTrial): Promise<void> {
  const {fastify, worker} = await generate(trial);
  console.log('Built packed SOAP 1.2 controls and the test credential adapter.');
  const {buildServer} = await import(pathToFileURL(path.join(fastify, 'dist/server.js')).href) as {
    buildServer(config: object): Promise<FastifyInstance>;
  };
  const certDir = path.join(trial.root, 'test/conformance/fixtures/soap/content-model');
  const caFile = path.join(certDir, 'test-cert.pem'), cert = await readFile(caFile, 'utf8');
  const key = await readFile(path.join(certDir, 'test-key.pem'));
  const token = randomUUID(), sessionValue = 'qualification & session';
  const tokenEnv = 'CHECKED_TRIAL_' + randomUUID().replaceAll('-', '');
  type Authorization = 'absent' | 'expected' | 'wrong-test-value';
  const calls: {action: string; tls: boolean; authorization: Authorization; session?: string; input: string}[] = [];
  let receiveError: unknown;
  const handler = (tls: boolean): RequestListener => (req, res) => {
    void text(req).then(xml => {
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/exchange');
      assert.equal(req.headers.soapaction, undefined);
      const media = /^application\/soap\+xml; charset=utf-8; action="urn:(query|notify|secured)"$/.exec(req.headers['content-type'] ?? '');
      assert(media, 'Expected a SOAP 1.2 media type and action');
      const action = media[1]!, tags = readEnvelope(xml);
      const header = tags.find(tag => tag.name === '{' + ns + '}Session');
      if (header) assert.equal(header.parent, '{' + soap + '}Header');
      assert.equal(tags.at(-1)!.parent, '{' + soap + '}Body');
      const session = header?.text;
      assert.deepEqual(tags.map(tag => tag.name), ['{' + soap + '}Envelope',
        ...(session === undefined ? [] : ['{' + soap + '}Header', '{' + ns + '}Session']), '{' + soap + '}Body', '{' + ns + '}Request']);
      const input = tags.at(-1)!.text;
      const field = req.headers.authorization;
      const authorization: Authorization = field === undefined ? 'absent' : field === 'Bearer ' + token ? 'expected' : 'wrong-test-value';
      if (authorization === 'wrong-test-value') assert(field === 'Bearer invalid-test-bearer', 'Unexpected Authorization field');
      calls.push({action, tls, authorization, session, input});
      if (action === 'secured' && (!tls || authorization !== 'expected' || session !== sessionValue)) {res.writeHead(401).end(); return;}
      if (action === 'notify') {
        res.writeHead(202, {'content-type': 'application/soap+xml'}).end(input === 'bad ack' ? 'unexpected' : '');
        return;
      }
      const fault = input === 'fault';
      const body = fault
        ? '<s:Fault><s:Code><s:Value>s:Receiver</s:Value></s:Code><s:Reason><s:Text xml:lang="en">Offline</s:Text></s:Reason></s:Fault>'
        : '<e:Reply>' + (action === 'secured' ? 'authorized' : 'online') + '</e:Reply>';
      res.writeHead(fault ? 500 : 200, {'content-type': 'application/soap+xml; charset=utf-8'}).end(
        '<s:Envelope xmlns:s="' + soap + '" xmlns:e="' + ns + '"><s:Body>' + body + '</s:Body></s:Envelope>');
    }).catch(error => {receiveError = error; res.writeHead(500).end();});
  };
  const http = createServer(handler(false)), https = createTlsServer({key, cert}, handler(true));
  const apps: FastifyInstance[] = [], workers: Awaited<ReturnType<typeof startPackedWorker>>[] = [];
  const node = async (endpoint: string, config: object = {}) => {
    const app = await buildServer({endpoint, ...config});
    apps.push(app);
    return app.listen({host: '127.0.0.1', port: 0});
  };
  const isolate = async (endpoint: string, trust?: string, adapter = false, credential: string = token) => {
    const runtime = await startPackedWorker(worker, endpoint, {trustedCertificate: trust,
      ...(adapter ? {bundle: 'secured-dist', configName: 'secured-wrangler.json'} : {}),
      bindings: {TRIAL_SESSION: sessionValue, TRIAL_BEARER: credential}});
    workers.push(runtime);
    return runtime.ready;
  };
  try {
    const clear = await listen(http, 'http'), secure = await listen(https, 'https');
    const refusedNode = await post(await node(secure), 'Query', 'ping');
    assert.deepEqual(refusedNode, {status: 502, type: 'application/json; charset=utf-8', upstream: null,
      body: {kind: 'transport', rule: 'HTTP exchange failed'}});
    const refusedWorker = await post(await isolate(secure, ''), 'Query', 'ping');
    assert.equal(refusedWorker.status, 500);
    assert.equal(refusedWorker.type?.split(';')[0], 'text/plain');
    assert.match(String(refusedWorker.body), /TLS handshake failed.*UnknownIssuer/i);
    assert.equal(refusedWorker.upstream, null);
    assert.equal(calls.length, 0);
    console.log('Untrusted private HTTPS: Fastify returned checked JSON 502; local workerd returned plain-text 500 UnknownIssuer. Zero origin HTTP requests.');
    const trustedNode = await node(secure, {caFile});
    const trustedWorker = await isolate(secure, cert);
    for (const [tls, hosts] of [[false, [await node(clear), await isolate(clear)]], [true, [trustedNode, trustedWorker]]] as const) {
      for (const input of ['ping', 'fault', 'notify', 'bad ack']) {
        const oneWay = input === 'notify' || input === 'bad ack', operation = oneWay ? 'Notify' : 'Query';
        const before: number = calls.length;
        const [control, candidate] = await Promise.all(hosts.map(host => post(host, operation, input)));
        assert.ifError(receiveError);
        assert.deepEqual(candidate, control, operation + ' ' + input + ' on ' + (tls ? 'HTTPS' : 'HTTP'));
        if (input === 'ping') assert.deepEqual(control, {status: 200, type: 'application/json', upstream: '200', body: 'online'});
        if (input === 'fault') assert.deepEqual(control, {status: 502, type: 'application/json', upstream: '500', body: {fault: {
          version: '1.2', code: {namespace: soap, local: 'Receiver'}, string: 'Offline', subcodes: [], reasons: [{lang: 'en', text: 'Offline'}]}}});
        if (input === 'notify') assert.deepEqual(control, {status: 202, type: null, upstream: '202', body: ''});
        if (input === 'bad ack') {
          assert.equal(control.status, 502);
          assert.equal(control.upstream, '202');
          assert.equal((control.body as {kind: string}).kind, 'protocol');
        }
        const wire = {action: oneWay ? 'notify' : 'query', tls, authorization: 'absent', session: undefined, input};
        assert.deepEqual(calls.slice(before), [wire, wire]);
      }
      console.log('SOAP 1.2 over ' + (tls ? 'verified HTTPS' : 'HTTP') + ': success, SOAP fault, empty 202 and nonempty acknowledgement refusal matched.');
    }
    const before: number = calls.length;
    process.env[tokenEnv] = token;
    const upstream = {profile: 'bearer', tokenEnv}, headerValues = {[headerId]: sessionValue};
    const noHeader = await node(secure, {caFile, upstream});
    for (const host of [noHeader, trustedWorker]) {
      const missing = await post(host, 'Secured', 'private');
      assert.deepEqual(missing.body, {kind: 'value-invalid', rule: 'missing declared SOAP header value'});
      assert.equal(missing.status, 400);
    }
    assert.equal(calls.length, before);
    const noCredential = await post(await node(secure, {caFile, headerValues}), 'Secured', 'private');
    assert.equal(noCredential.status, 502);
    assert.equal(noCredential.upstream, '401');
    const authorized = await post(await node(secure, {caFile, upstream, headerValues}), 'Secured', 'private');
    assert.deepEqual(authorized, {status: 200, type: 'application/json', upstream: '200', body: 'authorized'});
    const wrongCredential = await post(await isolate(secure, cert, true, 'invalid-test-bearer'), 'Secured', 'private');
    assert.deepEqual(wrongCredential, noCredential);
    const wired = await post(await isolate(secure, cert, true), 'Secured', 'private');
    assert.deepEqual(wired, authorized, 'Consumer Worker with explicit security and header bindings');
    assert.deepEqual(calls.slice(before), ['absent', 'expected', 'wrong-test-value', 'expected'].map(authorization => ({
      action: 'secured', tls: true, session: sessionValue, authorization, input: 'private'})));
    console.log('Secured operation: configured Fastify sent both values over TLS; generated Worker returned 400 before dispatch. Missing or incorrect bearer received upstream 401. Explicit Worker bindings matched Fastify.');
  } finally {
    delete process.env[tokenEnv];
    const closed = await Promise.allSettled([...workers.map(runtime => runtime.dispose()), ...apps.map(app => app.close())]);
    for (const server of [http, https]) {
      server.closeAllConnections();
      if (server.listening) await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
    const failures = closed.filter(result => result.status === 'rejected');
    if (failures.length) throw new AggregateError(failures.map(failure => failure.reason), 'Local host cleanup failed');
  }
}
