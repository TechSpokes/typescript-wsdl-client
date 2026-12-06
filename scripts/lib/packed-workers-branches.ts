import assert from 'node:assert/strict';
import {once} from 'node:events';
import {copyFile, cp, rm} from 'node:fs/promises';
import {createServer} from 'node:http';
import path from 'node:path';
import {text} from 'node:stream/consumers';
import {pathToFileURL} from 'node:url';
import type {FastifyInstance} from 'fastify';
import {readWireElements} from '../../test/helpers/streamWireXml.js';
import {startPackedWorker, type PackedTrial} from './packed-workerd.js';

/** Qualify the declared application-error branch using two installed hosts and an independent SOAP origin. */
export async function compareResponseBranches(trial: PackedTrial): Promise<void> {
  const project = path.join(trial.consumer, 'branches');
  const inputs = path.join(project, 'inputs');
  await cp(path.join(trial.root, 'test/conformance/fixtures/soap/response-branches'), inputs, {recursive: true});
  const author = path.join(trial.consumer, 'tools', 'author-branches.ts');
  await copyFile(path.join(trial.root, 'test/helpers/responseBranchesAuthoringProcess.ts'), author);
  await trial.run([author, '--worker-pair'], project);
  await rm(inputs, {recursive: true});
  const node = path.join(project, 'soap11'), worker = path.join(project, 'worker11');
  for (const host of [node, worker]) {
    await trial.run([trial.npmCli, 'install', '--no-audit', '--no-fund', '--prefer-offline', trial.tarball], host);
    if (host === worker) await trial.run([trial.npmCli, 'run', 'typecheck'], host);
    await trial.run([trial.npmCli, 'run', 'build'], host);
  }
  const {buildServer} = await import(pathToFileURL(path.join(node, 'dist/server.js')).href) as {
    buildServer(config: {endpoint: string}): Promise<FastifyInstance>;
  };
  let calls = 0, wireError: unknown;
  const origin = createServer((req, res) => {
    void text(req).then(xml => {
      calls++;
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/branches');
      assert.equal(req.headers.soapaction, '"urn:test:fetch"');
      const tags = readWireElements(xml);
      assert.deepEqual(tags.map(tag => tag.name), ['{http://schemas.xmlsoap.org/soap/envelope/}Envelope',
        '{http://schemas.xmlsoap.org/soap/envelope/}Body', '{urn:test:outer}Request']);
      assert.equal(tags[2]!.text, 'owned-request');
      res.writeHead(200, {'content-type': 'text/xml; charset=utf-8'}).end(
        '<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><o:OuterResponse xmlns:o="urn:test:outer" xmlns:p="urn:test:payload">' +
        '<Wrapper Marker="owned"><Response><p:ApplicationError Retryable="false"><p:Code>42</p:Code><p:Message>Unavailable</p:Message>' +
        '</p:ApplicationError></Response></Wrapper></o:OuterResponse></s:Body></s:Envelope>');
    }).catch(error => {wireError = error; res.writeHead(500).end();});
  });
  let app: FastifyInstance | undefined;
  let runtime: Awaited<ReturnType<typeof startPackedWorker>> | undefined;
  try {
    origin.listen(0, '127.0.0.1');
    await once(origin, 'listening');
    const address = origin.address();
    assert(address && typeof address !== 'string');
    const endpoint = 'http://127.0.0.1:' + address.port + '/branches';
    app = await buildServer({endpoint});
    runtime = await startPackedWorker(worker, endpoint);
    for (const host of [await app.listen({host: '127.0.0.1', port: 0}), await runtime.ready]) {
      const reply = await fetch(new URL('/v1/branches/Fetch', host), {method: 'POST', headers: {'content-type': 'application/json'},
        body: JSON.stringify('owned-request'), signal: AbortSignal.timeout(15_000)});
      assert.ifError(wireError);
      assert.equal(reply.status, 502);
      assert.equal(reply.headers.get('x-wsdl-tsc-upstream-status'), '200');
      assert.deepEqual(await reply.json(), {kind: 'application-error', branch: 'application-error',
        value: {Wrapper: {Marker: 'owned', Response: {ApplicationError: {Retryable: false, Code: 42, Message: 'Unavailable'}}}}});
    }
    assert.equal(calls, 2);
    console.log('Both packed hosts mapped the HTTP 200 SOAP application error to the declared JSON 502 branch.');
  } finally {
    try {await runtime?.dispose();} finally {
      try {await app?.close();} finally {
        origin.closeAllConnections();
        await new Promise<void>((resolve, reject) => origin.close(error => error ? reject(error) : resolve()));
      }
    }
  }
}
