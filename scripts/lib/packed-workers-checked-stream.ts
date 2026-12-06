import assert from 'node:assert/strict';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {copyFile, mkdir, writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import {text} from 'node:stream/consumers';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import type {FastifyInstance} from 'fastify';
import {readWireElements} from '../../test/helpers/streamWireXml.js';
import {startPackedWorker, type PackedTrial} from './packed-workerd.js';
import {observeHeap} from './packed-workers-streaming.js';

const soap = 'http://schemas.xmlsoap.org/soap/envelope/', ns = 'urn:workers:rows';
const route = '/v1/rows/Read';
const payload = 'r'.repeat(64 * 1024);
const timeoutMs = 1800;
const limits = {maxRecordBytes: 96 * 1024, maxRetainedBytes: 128 * 1024};
const envelope = '<s:Envelope xmlns:s="' + soap + '"><s:Body>';
export const checkedStreamSiblingHeaders = {[JSON.stringify(['input', ns, 'PingInput', 'session', null])]: 'checked fixture'};

export async function generateCheckedStreamHosts(trial: PackedTrial, targets: readonly ('fastify' | 'cloudflare-workers')[] = ['fastify', 'cloudflare-workers']) {
  const wsdl = path.join(trial.consumer, 'checked-stream.wsdl');
  await copyFile(path.join(trial.root, 'test/fixtures/workers-streaming/checked-rows.wsdl'), wsdl);
  const config = path.join(trial.consumer, 'checked-stream.json');
  const selection = {selector: {portType: {namespace: ns, local: 'RowsPortType'}, binding: {namespace: ns, local: 'RowsBinding'}, operation: 'Read'},
    path: ['ReadResponse', 'Row'].map(local => ({namespace: ns, local})), format: 'ndjson', completionMarker: true};
  await writeFile(config, JSON.stringify({streams: [selection]}));
  const projects = {fastify: path.join(trial.consumer, 'checked-stream-fastify'), worker: path.join(trial.consumer, 'checked-stream-worker')};
  for (const target of targets) {
    const project = target === 'fastify' ? projects.fastify : projects.worker;
    await mkdir(project, {recursive: true});
    const args = [trial.cli, 'pipeline', '--wsdl-source', wsdl, '--model', 'checked-components-v1', '--checked-config', config,
      '--gateway-target', target, '--gateway-dir', 'gateway', '--client-dir', 'client', '--openapi-file', 'openapi.json',
      '--gateway-service-name', 'rows', '--gateway-version-prefix', 'v1', '--init-app', '--app-dir', '.'];
    if (target === 'cloudflare-workers') {
      await writeFile(config, JSON.stringify({streams: [{...selection, format: 'json-array'}]}));
      try {
        await assert.rejects(trial.run(args, project), /completionMarker requires format ndjson/);
        await writeFile(config, JSON.stringify({streams: [{...selection, format: 'json-array', completionMarker: false}]}));
        await assert.rejects(trial.run(args, project), /Workers streaming requires format ndjson/);
      }
      finally {await writeFile(config, JSON.stringify({streams: [selection]}));}
    }
    await trial.run(args, project);
    await trial.run([trial.npmCli, 'install', '--no-audit', '--no-fund', '--prefer-offline', trial.tarball], project);
    if (target === 'cloudflare-workers') await trial.run([trial.npmCli, 'run', 'typecheck'], project);
    await trial.run([trial.npmCli, 'run', 'build'], project);
  }
  return projects;
}

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>(open => {resolve = open;});
  return {promise, resolve};
}

export function checkedStreamProfile(count: number, mode: 'complete' | 'stall' | 'fault' | 'reset' | 'invalid' | 'invalid-tail' | 'short-http' | 'oversized' = 'complete') {
  return {count, mode, first: gate(), gate: gate(), tailGate: gate(), closed: gate(),
    sent: 0, bytes: 0, finished: false, error: undefined as unknown};
}

/** Separate SOAP wire oracle used by both generated hosts, with a barrier after the first record. */
export async function startCheckedStreamOrigin(current: (limit: number) => ReturnType<typeof checkedStreamProfile>) {
  let wireError: unknown;
  const server = createServer((req, res) => {
    void (async () => {
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/rows');
      assert.equal(req.headers['content-type'], 'text/xml; charset=utf-8');
      const request = readWireElements(await text(req));
      if (req.headers.soapaction === '"urn:rows:ping"') {
        assert.deepEqual(request.map(item => item.name), ['{' + soap + '}Envelope', '{' + soap + '}Header', '{' + ns + '}Session',
          '{' + soap + '}Body', '{' + ns + '}Ping']);
        assert.equal(request[2]!.text, 'checked fixture');
        res.writeHead(200, {'content-type': 'text/xml; charset=utf-8'}).end(envelope + '<PingResponse xmlns="' + ns + '">pong</PingResponse></s:Body></s:Envelope>');
        return;
      }
      assert.equal(req.headers.soapaction, '"urn:rows:read"');
      assert.deepEqual(request.map(item => item.name), ['{' + soap + '}Envelope', '{' + soap + '}Body', '{' + ns + '}Read', '{' + ns + '}limit']);
      const profile = current(Number(request.at(-1)!.text));
      const connection = new AbortController();
      res.once('close', () => {connection.abort(); profile.closed.resolve();});
      try {
        res.writeHead(profile.mode === 'fault' ? 500 : 200, {'content-type': 'text/xml; charset=utf-8', 'cache-control': 'no-store, no-transform',
          ...(profile.mode === 'short-http' && {'content-length': 1_000_000, connection: 'close'})});
        if (profile.mode === 'fault') {
          res.end(envelope + '<s:Fault><faultcode>s:Server</faultcode><faultstring>Fixture fault</faultstring></s:Fault></s:Body></s:Envelope>');
          return;
        }
        const write = async (value: string) => {
          profile.bytes += Buffer.byteLength(value);
          if (!res.write(value)) await once(res, 'drain', {signal: AbortSignal.any([connection.signal, AbortSignal.timeout(30_000)])});
        };
        await write(envelope + '<ReadResponse xmlns="' + ns + '">');
        for (let index = 0; index < profile.count && !res.destroyed; index++) {
          profile.sent++;
          await write('<Row><index>' + (profile.mode === 'invalid' && index === 1 ? 'invalid' : index) + '</index><data>' +
            (profile.mode === 'oversized' ? payload.repeat(2) : payload) + '</data></Row>');
          if (index === 0) {
            profile.first.resolve();
            await Promise.race([profile.gate.promise, profile.closed.promise]);
            if (profile.mode === 'reset') {res.destroy(); return;}
            if (profile.mode === 'stall') return;
          }
        }
        if (profile.mode === 'invalid-tail') await Promise.race([profile.tailGate.promise, profile.closed.promise]);
        if (!res.destroyed) {
          profile.finished = true;
          res.end(profile.mode === 'invalid-tail' ? '</WrongResponse></s:Body></s:Envelope>' : '</ReadResponse></s:Body></s:Envelope>');
        }
      } catch (error) {
        if (!connection.signal.aborted) profile.error = error;
        res.destroy();
      }
    })().catch(error => {wireError = error; res.destroy();});
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  return {endpoint: 'http://127.0.0.1:' + address.port + '/rows', checkWire: () => assert.ifError(wireError), async close() {
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }};
}

export async function openCheckedNdjson(host: URL | string, count: number, signal: AbortSignal) {
  return fetch(new URL(route, host), {method: 'POST', headers: {'content-type': 'application/json', 'accept-encoding': 'identity'},
    body: JSON.stringify({limit: count}), signal});
}

export function checkedNdjsonReader(response: Response) {
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type')?.split(';')[0], 'application/x-ndjson');
  const reader = response.body!.getReader(), decode = new TextDecoder('utf-8', {fatal: true});
  let pending = '', index = 0, sawMarker = false, completed = false;
  return {get sawCompletionMarker() {return sawMarker;}, get completed() {return completed;}, async next() {
    for (;;) {
      const end = pending.indexOf('\n');
      if (end !== -1) {
        assert.equal(sawMarker, false, 'The completion marker must be the final line');
        const value = JSON.parse(pending.slice(0, end)) as {record?: {index: number; data: string}; complete?: true};
        pending = pending.slice(end + 1);
        if (value.complete === true) {
          assert.deepEqual(value, {complete: true});
          sawMarker = true;
          continue;
        }
        assert.deepEqual(value, {record: {index: index++, data: payload}});
        return value.record;
      }
      const next = await reader.read();
      if (next.done) {
        assert.equal(pending + decode.decode(), '', 'Expected complete NDJSON lines');
        completed = sawMarker;
        return undefined;
      }
      pending += decode.decode(next.value, {stream: true});
    }
  }};
}

async function fastifyChild(project: string, endpoint: string) {
  const child = fork(pathToFileURL(import.meta.filename), ['--checked-fastify-child', project, endpoint],
    {execArgv: ['--import', import.meta.resolve('tsx')], stdio: ['ignore', 'inherit', 'inherit', 'ipc']});
  const stop = once(child, 'exit');
  const receive = async <T>(send?: string) => {
    const message = once(child, 'message', {signal: AbortSignal.timeout(10_000)});
    if (send) child.send(send);
    return await Promise.race([message.then(([value]) => value as T), stop.then(([code]) => {throw new Error('Fastify consumer exited: ' + code);})]);
  };
  try {
    const host = await receive<string>();
    return {host, sample: () => receive<HeapSample>('sample'), async close() {
      if (child.connected) child.disconnect();
      await stop;
    }};
  } catch (error) {
    child.kill();
    await stop;
    throw error;
  }
}

type HeapSample = {usedSize: number; backingStorageSize: number};
type StreamPeer = {label: string; host: URL | string; sample: () => Promise<HeapSample>};

/** Compare installed checked gateways with one intentionally slow consumer at a time. */
export async function compareCheckedWorkerStream(trial: PackedTrial) {
  const projects = await generateCheckedStreamHosts(trial);
  let current = checkedStreamProfile(0);
  const origin = await startCheckedStreamOrigin(count => {
    assert.equal(count, current.count);
    return current;
  });
  const resources: (() => void | Promise<void>)[] = [origin.close];
  let host = 'setup';
  try {
    const fastify = await fastifyChild(projects.fastify, origin.endpoint);
    resources.push(fastify.close);
    const worker = await startPackedWorker(projects.worker, origin.endpoint, {inspector: true,
      bindings: {SOAP_STREAM_OPTIONS: {timeoutMs, limits}, SOAP_HEADER_VALUES: checkedStreamSiblingHeaders}});
    resources.push(() => worker.dispose());
    const heap = await observeHeap(worker);
    resources.push(heap.close);
    const peers: StreamPeer[] = [{label: 'Fastify', host: fastify.host, sample: fastify.sample},
      {label: 'workerd', host: await worker.ready, sample: heap.sample}];
    const invalidBuffered = await startPackedWorker(projects.worker, origin.endpoint,
      {bindings: {SOAP_BUFFERED_OPTIONS: {timeoutMs: -1}, SOAP_HEADER_VALUES: checkedStreamSiblingHeaders}});
    resources.push(() => invalidBuffered.dispose());
    const isolatedHost = await invalidBuffered.ready;
    const refusedSibling = await fetch(new URL('/v1/rows/Ping', isolatedHost), {method: 'POST',
      headers: {'content-type': 'application/json'}, body: JSON.stringify('ping'), signal: AbortSignal.timeout(6000)});
    assert.equal(refusedSibling.status, 500);
    assert.deepEqual(await refusedSibling.json(), {kind: 'invalid-configuration', rule: 'Invalid SOAP binding configuration'});
    const isolatedStream = checkedNdjsonReader(await openCheckedNdjson(isolatedHost, current.count, AbortSignal.timeout(6000)));
    assert.equal(await isolatedStream.next(), undefined);
    assert.equal(isolatedStream.completed, true, 'Buffered configuration must not affect streamed routes');
    origin.checkWire();
    for (const peer of peers) {
      host = peer.label;
      const sibling = await fetch(new URL('/v1/rows/Ping', peer.host), {method: 'POST', headers: {'content-type': 'application/json'},
        body: JSON.stringify('ping'), signal: AbortSignal.timeout(6000)});
      origin.checkWire();
      const siblingBody = await sibling.text();
      assert.equal(sibling.status, 200, peer.label + ' buffered sibling: ' + siblingBody);
      assert.equal(JSON.parse(siblingBody), 'pong');
      current = checkedStreamProfile(2, 'fault');
      const fault = await openCheckedNdjson(peer.host, current.count, AbortSignal.timeout(6000));
      assert.equal(fault.status, 502);
      assert.equal((await fault.json() as {fault: {string: string}}).fault.string, 'Fixture fault');
      if (peer.label === 'workerd') {
        current = checkedStreamProfile(2, 'oversized');
        const oversized = await openCheckedNdjson(peer.host, current.count, AbortSignal.timeout(6000));
        assert.equal(oversized.status, 502);
        assert.deepEqual(await oversized.json(), {kind: 'resource-limit', rule: 'SOAP stream record byte limit'});
        current.gate.resolve();
        await current.closed.promise;
      }
      current = checkedStreamProfile(0);
      const empty = checkedNdjsonReader(await openCheckedNdjson(peer.host, current.count, AbortSignal.timeout(6000)));
      assert.equal(await empty.next(), undefined);
      assert.equal(empty.completed, true, 'An empty successful stream must emit the completion marker');
      for (const mode of ['reset', 'invalid', 'invalid-tail', 'short-http'] as const) {
        current = checkedStreamProfile(2, mode);
        const reader = checkedNdjsonReader(await openCheckedNdjson(peer.host, current.count, AbortSignal.timeout(6000)));
        assert.equal((await reader.next())?.index, 0);
        current.gate.resolve();
        if (mode === 'short-http' || mode === 'invalid-tail') assert.equal((await reader.next())?.index, 1);
        current.tailGate.resolve();
        await assert.rejects(() => reader.next(), /terminated|stream|other side|socket/i);
        assert.equal(reader.sawCompletionMarker, false);
        assert.ifError(current.error);
      }
      current = checkedStreamProfile(2, 'stall');
      const client = new AbortController();
      const response = await openCheckedNdjson(peer.host, current.count, AbortSignal.any([client.signal, AbortSignal.timeout(6000)]));
      assert.equal((await checkedNdjsonReader(response).next())?.index, 0);
      const disconnected = performance.now();
      client.abort();
      current.gate.resolve();
      assert(await Promise.race([current.closed.promise.then(() => true), delay(timeoutMs + 3000, false)]));
      const closeMs = Math.round(performance.now() - disconnected);
      assert.equal(current.finished, false);

      current = checkedStreamProfile(512);
      const samples = [await peer.sample()];
      const reader = checkedNdjsonReader(await openCheckedNdjson(peer.host, current.count, AbortSignal.timeout(60_000)));
      assert.equal((await reader.next())?.index, 0);
      assert.equal(current.sent, 1, 'First record must reach the consumer before the origin gate opens');
      current.gate.resolve();
      await delay(500);
      const sentWhilePaused = current.sent;
      assert(sentWhilePaused < current.count, 'A paused REST consumer must backpressure the SOAP origin');
      samples.push(await peer.sample());
      for (let count = 1; count < current.count; count++) {
        assert.equal((await reader.next())?.index, count);
        if (count % 32 === 0) {samples.push(await peer.sample()); await delay(20);}
      }
      assert.equal(await reader.next(), undefined);
      assert.equal(reader.completed, true);
      assert.equal(current.finished, true);
      assert.ifError(current.error);
      const mib = (bytes: number) => (bytes / (1024 * 1024)).toFixed(2);
      const peak = (key: keyof HeapSample) => mib(Math.max(...samples.map(sample => sample[key])));
      console.log(peer.label + ' checked NDJSON: ' + current.count + ' records, ' + mib(current.bytes) + ' MiB SOAP, ' +
        sentWhilePaused + ' records written during pause, disconnect-to-origin-close ' + closeMs + ' ms. ' +
        'Sampled JS heap baseline/peak ' + mib(samples[0]!.usedSize) + '/' + peak('usedSize') + ' MiB, ' +
        'backing storage baseline/peak ' + mib(samples[0]!.backingStorageSize) + '/' + peak('backingStorageSize') + ' MiB.');
    }
  } catch (cause) {
    throw new Error(host + ' checked NDJSON fixture failed in ' + current.mode + ' with ' + current.count + ' expected records', {cause});
  } finally {
    current.gate.resolve();
    current.tailGate.resolve();
    const cleanup = await Promise.allSettled(resources.reverse().map(async close => close()));
    const failures = cleanup.filter(result => result.status === 'rejected');
    if (failures.length) throw new AggregateError(failures.map(failure => failure.reason), 'Local stream comparison cleanup failed');
  }
}

if (process.argv[2] === '--checked-fastify-child') {
  const [, , , project, endpoint] = process.argv;
  assert(project && endpoint && process.send);
  const {buildServer} = await import(pathToFileURL(path.join(project, 'dist/server.js')).href) as {
    buildServer(config: object): Promise<FastifyInstance>;
  };
  const app = await buildServer({endpoint, allowedEndpoints: [endpoint], timeoutMs, headerValues: checkedStreamSiblingHeaders});
  process.once('disconnect', () => {void app.close();});
  process.on('message', (message: unknown) => {
    if (message !== 'sample') return;
    const {heapUsed, arrayBuffers} = process.memoryUsage();
    process.send?.({usedSize: heapUsed, backingStorageSize: arrayBuffers});
  });
  process.send(await app.listen({host: '127.0.0.1', port: 0}));
}
