import assert from 'node:assert/strict';
import {once} from 'node:events';
import {copyFile, readFile, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import path from 'node:path';
import {text} from 'node:stream/consumers';
import {pathToFileURL} from 'node:url';
import type {FastifyInstance, FastifyPluginAsync} from 'fastify';
import {readWireElements} from '../../test/helpers/streamWireXml.js';
import {lockedDependencies} from './candidate-package.js';
import {buildProbe, startPackedWorker, type PackedTrial} from './packed-workerd.js';

const soap = 'http://schemas.xmlsoap.org/soap/envelope/', ns = 'urn:workers:rows';
const payload = 'r'.repeat(64 * 1024);
type Format = 'ndjson' | 'json-array';
function createGate() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => {resolve = done;});
  return {resolve, promise};
}
function profileFor(count: number) {
  return {count, finished: false, truncate: false, bytes: 0, calls: 0, gate: createGate(), firstWritten: createGate(), closed: createGate()};
}
type Profile = ReturnType<typeof profileFor>;

async function generate(trial: PackedTrial, project: string, format: Format, worker: boolean) {
  const sub = worker ? 'stream' : format;
  await copyFile(path.join(trial.root, 'test/fixtures/workers-streaming/rows.wsdl'), path.join(project, 'rows.wsdl'));
  const config = sub + '.json';
  await writeFile(path.join(project, config), JSON.stringify({operations: {Read: {format, recordType: 'Row', recordPath: ['ReadResponse', 'Row']}}}));
  const args = ['pipeline', '--wsdl-source', 'rows.wsdl', '--client-dir', sub + '-client', '--gateway-dir', sub + '-gateway',
    '--openapi-file', sub + '-openapi.json', '--gateway-version-prefix', 'v1', '--gateway-service-name', 'rows', '--stream-config', config];
  await assert.rejects(trial.run([trial.cli, ...args, '--model', 'checked-components-v1', '--gateway-target', worker ? 'cloudflare-workers' : 'fastify'], project),
    /Unsupported checked model option: --stream-config/);
  await trial.run([trial.cli, ...args, '--openapi-format', 'json'], project);
}

export async function observeHeap(runtime: Awaited<ReturnType<typeof startPackedWorker>>) {
  const inspector = await runtime.getInspectorURL();
  inspector.protocol = 'http:';
  const listing = await fetch(new URL('/json/list', inspector), {signal: AbortSignal.timeout(10_000)});
  assert.equal(listing.status, 200);
  const targets = await listing.json() as {id: string; webSocketDebuggerUrl: string}[];
  const target = targets.find(item => item.id === 'core:user:stream-trial');
  assert(target, 'Missing isolate inspector target');
  const endpoint = new URL(target.webSocketDebuggerUrl);
  assert.equal(endpoint.host, inspector.host);
  const socket = new WebSocket(endpoint);
  let id = 0;
  try {await once(socket, 'open', {signal: AbortSignal.timeout(10_000)});} catch (error) {socket.close(); throw error;}
  return {
    close: () => socket.close(),
    async sample() {
      const timeout = AbortSignal.timeout(10_000);
      const requestId = ++id;
      let incoming = once(socket, 'message', {signal: timeout});
      socket.send(JSON.stringify({id: requestId, method: 'Runtime.getHeapUsage'}));
      for (;;) {
        const [message] = await incoming as [MessageEvent<string>];
        const reply = JSON.parse(message.data) as {id?: number; result?: {usedSize: number; backingStorageSize: number}};
        if (reply.id === requestId) {
          assert(reply.result && Number.isFinite(reply.result.usedSize) && Number.isFinite(reply.result.backingStorageSize));
          return reply.result;
        }
        incoming = once(socket, 'message', {signal: timeout});
      }
    },
  };
}

/** Probes the packed legacy streaming implementation in an isolated Worker, using upstream EOF as a barrier. */
export async function compareStreaming(trial: PackedTrial) {
  const worker = path.join(trial.consumer, 'worker'), fastify = path.join(trial.consumer, 'fastify');
  await trial.run([trial.npmCli, 'install', '--no-save', '--no-audit', '--no-fund', '--prefer-offline', ...lockedDependencies(['fastify-plugin'])], fastify);
  // The legacy encoder module has a type-only Fastify import even when used in a Worker.
  await trial.run([trial.npmCli, 'install', '--no-save', '--no-audit', '--no-fund', '--prefer-offline', ...lockedDependencies(['fastify'])], worker);
  await generate(trial, worker, 'ndjson', true);
  await copyFile(path.join(trial.root, 'test/fixtures/workers-streaming/entry.tpl.txt'), path.join(worker, 'stream-entry.ts'));
  const settings = JSON.parse(await readFile(path.join(worker, 'worker-settings.json'), 'utf8')) as Record<string, unknown>;
  const config = 'stream-wrangler.json', bundle = 'stream-dist';
  await writeFile(path.join(worker, config), JSON.stringify({...settings, main: 'stream-entry.ts', find_additional_modules: true,
    rules: [{type: 'Data', globs: ['rows.wsdl'], fallthrough: false}, {type: 'Text', globs: [], fallthrough: false},
      {type: 'CompiledWasm', globs: [], fallthrough: false}]}));
  await buildProbe(trial, worker, 'stream-entry', config, bundle);
  let profile: Profile | undefined, receiveError: unknown;
  const server = createServer((req, res) => {
    void (async () => {
      const current = profile;
      assert(current, 'Expected one active stream');
      res.once('close', current.closed.resolve);
      current.calls++;
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/rows');
      assert.equal(req.headers.soapaction, '"urn:rows:read"');
      const wire = readWireElements(await text(req));
      assert.deepEqual(wire.map(e => e.name), ['{' + soap + '}Envelope', '{' + soap + '}Body', '{' + ns + '}Read', '{' + ns + '}limit']);
      assert.equal(wire.at(-1)!.text, String(current.count));
      res.writeHead(200, {'content-type': 'text/xml; charset=utf-8'});
      const write = async (chunk: string) => {
        current.bytes += Buffer.byteLength(chunk);
        if (!res.write(chunk)) await once(res, 'drain', {signal: AbortSignal.timeout(30_000)});
      };
      await write('<s:Envelope xmlns:s="' + soap + '"><s:Body><ReadResponse xmlns="' + ns + '">');
      for (let i = 0; i < current.count; i++) {
        await write('<Row><index>' + i + '</index><data>' + payload + '</data></Row>');
        if (i === 0) {
          current.firstWritten.resolve();
          await current.gate.promise;
          if (current.truncate) {res.destroy(); return;}
          if (res.destroyed) return;
        }
      }
      await write('</ReadResponse></s:Body></s:Envelope>');
      current.finished = true;
      res.end();
    })().catch(error => {receiveError = error; res.destroy();});
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  const endpoint = 'http://127.0.0.1:' + address.port + '/rows';
  const apps: FastifyInstance[] = [];
  let runtime: Awaited<ReturnType<typeof startPackedWorker>> | undefined;
  async function verify(host: string, url: URL, format: Format, count: number, heap?: Awaited<ReturnType<typeof observeHeap>>, encoding = 'identity') {
    const current = profileFor(count);
    profile = current;
    let grace: NodeJS.Timeout | undefined, releasedByTimer = false;
    if (encoding === 'gzip') void current.firstWritten.promise.then(() => {
      grace = setTimeout(() => {releasedByTimer = true; current.gate.resolve();}, 2_000);
    });
    try {
      const samples = heap ? [await heap.sample()] : [];
      let nextSample = 1;
      const res = await fetch(url, {method: 'POST', headers: {'content-type': 'application/json', 'accept-encoding': encoding}, body: JSON.stringify({limit: count}),
        signal: AbortSignal.timeout(count > 2 ? 120_000 : 20_000)});
      if (res.status !== 200) throw new Error(host + ' stream HTTP ' + res.status + ': ' + await res.text());
      assert.equal(res.headers.get('content-type')?.split(';')[0], format === 'ndjson' ? 'application/x-ndjson' : 'application/json');
      const servedEncoding = res.headers.get('content-encoding') ?? 'identity';
      assert.equal(servedEncoding, encoding === 'gzip' && host === 'workerd adapter' ? 'gzip' : 'identity');
      let pending = '', seen = 0, firstReceived = false;
      const decoder = new TextDecoder();
      function checkRow(row: {index?: unknown; data?: unknown}, index: number) {
        assert.deepEqual(Object.keys(row).sort(), ['data', 'index']);
        assert.equal(row.index, index);
        assert(row.data === payload, 'Unexpected row payload at index ' + index);
      }
      const check = (row: Parameters<typeof checkRow>[0]) => {checkRow(row, seen); seen++;};
      for await (const chunk of res.body!) {
        pending += decoder.decode(chunk, {stream: true});
        const firstEnd: number = firstReceived ? -1 : pending.indexOf('}');
        if (firstEnd >= 0) {
          checkRow(JSON.parse(pending.slice(format === 'json-array' ? 1 : 0, firstEnd + 1)), 0);
          if (encoding === 'identity') assert.equal(current.finished, false);
          firstReceived = true;
          clearTimeout(grace);
          current.gate.resolve();
        }
        if (format === 'ndjson') {
          let newline: number;
          while ((newline = pending.indexOf('\n')) !== -1) {
            check(JSON.parse(pending.slice(0, newline)));
            pending = pending.slice(newline + 1);
          }
        }
        if (heap && seen >= nextSample) {
          samples.push(await heap.sample());
          nextSample = seen + 256;
        }
      }
      pending += decoder.decode();
      if (format === 'json-array') (JSON.parse(pending) as Parameters<typeof checkRow>[0][]).forEach(check);
      else assert.equal(pending, '');
      assert.ifError(receiveError);
      assert.equal(firstReceived, true);
      assert.equal(seen, count);
      assert.equal(current.finished, true);
      assert.equal(current.calls, 1);
      if (heap) {
        samples.push(await heap.sample());
        const mib = (n: number) => (n / 1048576).toFixed(2);
        console.log('Isolate inspector (' + samples.length + ' samples): JS heap baseline ' + mib(samples[0]!.usedSize) +
          ' MiB, sampled maximum ' + mib(Math.max(...samples.map(s => s.usedSize))) + ' MiB; backing storage baseline ' +
          mib(samples[0]!.backingStorageSize) + ' MiB, sampled maximum ' + mib(Math.max(...samples.map(s => s.backingStorageSize))) + ' MiB.');
      }
      const timing = releasedByTimer ? 'no complete record observed during the two-second hold' : 'first record received before origin gate release';
      console.log(host + ' ' + format + ' (requested ' + encoding + ', served ' + servedEncoding +
        '): ' + seen + ' ordered records, ' + current.bytes + ' SOAP bytes; ' + timing + '.');
    } catch (cause) {
      throw new Error(host + ' ' + format + ' failed after ' + current.calls + ' origin calls and ' + current.bytes + ' SOAP bytes', {cause: receiveError ?? cause});
    } finally {clearTimeout(grace); current.gate.resolve();}
  }
  async function verifyInterruption(host: string, url: URL, mode: 'client-disconnect' | 'origin-reset') {
    const current = profileFor(2);
    current.truncate = mode === 'origin-reset';
    profile = current;
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    try {
      const deadline = AbortSignal.timeout(15_000);
      const response = await fetch(url, {method: 'POST', headers: {'content-type': 'application/json', 'accept-encoding': 'identity'},
        body: JSON.stringify({limit: 2}), signal: AbortSignal.any([controller.signal, deadline])});
      assert.equal(response.status, 200);
      const reader = response.body!.getReader();
      let first = '';
      while (!first.includes('}')) {
        const {value, done} = await reader.read();
        assert(!done);
        first += new TextDecoder().decode(value);
      }
      const json = first.slice(mode === 'origin-reset' ? 1 : 0, first.indexOf('}') + 1);
      const row = JSON.parse(json) as {index: number; data: string};
      assert(row.index === 0 && row.data === payload);
      assert.equal(current.finished, false);
      assert.equal(current.calls, 1);
      if (mode === 'origin-reset') {
        current.gate.resolve();
        let reset = false;
        try {
          for (;;) {
            const {done, value} = await reader.read();
            if (done) break;
            first += new TextDecoder().decode(value);
          }
        } catch {deadline.throwIfAborted(); reset = true;}
        assert.throws(() => JSON.parse(first), SyntaxError);
        console.log(host + ' origin reset after first record: HTTP 200 with incomplete JSON array; downstream ' +
          (reset ? 'read failed.' : 'reached EOF.'));
        return;
      }
      controller.abort();
      const closed = await Promise.race([current.closed.promise.then(() => true), new Promise<boolean>(resolve => {
        timer = setTimeout(() => resolve(false), 5_000);
      })]);
      if (host === 'Fastify') assert(closed, 'Fastify must cancel upstream on downstream disconnect');
      console.log(host + ' downstream disconnect: ' + (closed ? 'SOAP origin closed before the second record.' : 'SOAP origin still open at five seconds.'));
    } finally {controller.abort(); clearTimeout(timer); current.gate.resolve();}
  }
  try {
    runtime = await startPackedWorker(worker, endpoint, {bundle, configName: config, inspector: true});
    const isolate = await runtime.ready;
    for (const format of ['ndjson', 'json-array'] as const) {
      await generate(trial, fastify, format, false);
      const {Rows} = await import(pathToFileURL(path.join(fastify, format + '-client/client.ts')).href) as {
        Rows: new (options: {source: string}) => {soapClient(): Promise<{setEndpoint(endpoint: string): void}>};
      };
      const client = new Rows({source: path.join(fastify, 'rows.wsdl')});
      (await client.soapClient()).setEndpoint(endpoint);
      const plugin = (await import(pathToFileURL(path.join(fastify, format + '-gateway/plugin.ts')).href)).default as FastifyPluginAsync<{client: typeof client}>;
      const createApp: typeof import('fastify').default = createRequire(path.join(fastify, 'package.json'))('fastify');
      const app = createApp();
      apps.push(app);
      await app.register(plugin, {client});
      const host = await app.listen({host: '127.0.0.1', port: 0});
      for (const [label, url] of [['Fastify', new URL('/read', host)], ['workerd adapter', new URL('/' + format, isolate)]] as const) {
        await verify(label, url, format, 2);
        await verifyInterruption(label, url, format === 'ndjson' ? 'client-disconnect' : 'origin-reset');
        if (format === 'json-array') await verify(label, url, format, 2, undefined, 'gzip');
      }
    }
    const heap = await observeHeap(runtime);
    try {await verify('workerd adapter', new URL('/ndjson', isolate), 'ndjson', 2112, heap);} finally {heap.close();}
  } finally {
    profile?.gate.resolve();
    try {await runtime?.dispose();} finally {
      await Promise.all(apps.map(app => app.close()));
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  }
}
