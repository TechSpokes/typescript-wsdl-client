import assert from 'node:assert/strict';
import {X509Certificate} from 'node:crypto';
import {once} from 'node:events';
import {copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import type {Server} from 'node:http';
import {createServer} from 'node:https';
import {createRequire} from 'node:module';
import path from 'node:path';
import {text} from 'node:stream/consumers';
import type {TLSSocket} from 'node:tls';
import {NtlmClient} from 'axios-ntlm';
import {runGenerationPipeline} from '../../src/pipeline.js';
import {runOwnedNode} from '../../test/helpers/ownedNodeProcess.js';
import {readWireElements} from '../../test/helpers/streamWireXml.js';
import {ntlmOrigin} from './auth-origin.js';

const root = process.cwd(), base = path.resolve('tmp/verification');
await mkdir(base, {recursive: true});
const run = await mkdtemp(path.join(base, 'run-worker-auth-'));
const app = path.join(run, 'app'), npm = process.env.npm_execpath;
assert(npm, 'Run npm run research:workerd:auth');
const env = {...process.env, NODE_USE_SYSTEM_CA: '1', npm_config_cache: path.resolve('tmp/cache/npm'), WRANGLER_SEND_METRICS: 'false',
  WRANGLER_LOG_PATH: path.join(run, 'wrangler.log'), XDG_CONFIG_HOME: path.join(run, 'config')};
const execute = (args: string[], cwd: string) => runOwnedNode(args, {cwd, env, timeoutMs: 240_000});

async function build() {
  const packed = await execute([npm!, 'pack', '--json', '--ignore-scripts', '--pack-destination', run], root);
  const [{filename}] = JSON.parse(packed.stdout) as [{filename: string}];
  await runGenerationPipeline({model: 'checked-components-v1', wsdl: path.resolve('test/fixtures/workers-soap12/service.wsdl'),
    clientOutDir: path.join(app, 'client'), openapi: {outFile: path.join(app, 'openapi.json')},
    gateway: {outDir: path.join(app, 'gateway'), serviceSlug: 'exchange', versionSlug: 'v1', target: 'cloudflare-workers'}, app: {appDir: app}});
  await execute([npm!, 'install', '--no-fund', '--no-audit', '--prefer-offline', path.join(run, filename)], app);
  for (const name of ['auth-entry', 'certificate-http'])
    await copyFile(new URL('./' + name + '.tpl.txt', import.meta.url), path.join(app, name + '.ts'));
  const settingsFile = path.join(app, 'worker-settings.json');
  const settings = JSON.parse(await readFile(settingsFile, 'utf8')) as {alias: Record<string, string>};
  await writeFile(settingsFile, JSON.stringify({...settings, main: 'auth-entry.ts', vars: {NTLM_FIXTURE: '', SOAP_ENDPOINT: ''},
    mtls_certificates: [{binding: 'PROBE_MTLS', certificate_id: '00000000-0000-4000-8000-000000000000'}],
    alias: {...settings.alias, 'soap/lib/http.js': './certificate-http.ts'}}));
  const tsconfig = path.join(app, 'tsconfig.json');
  const config = JSON.parse(await readFile(tsconfig, 'utf8')) as {include: string[]};
  config.include.push('auth-entry.ts', 'certificate-http.ts');
  await writeFile(tsconfig, JSON.stringify(config));
  await execute([npm!, 'run', 'typecheck'], app);
  await execute([npm!, 'run', 'build'], app);
}

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert(address && typeof address !== 'string');
  return '127.0.0.1:' + address.port;
}

async function verify() {
  const require = createRequire(path.join(app, 'package.json'));
  const {Miniflare, convertV4MiniflareOptions} = require('miniflare') as {
    Miniflare: new (options: unknown) => {ready: Promise<URL>; dispose(): Promise<void>};
    convertV4MiniflareOptions(options: object): unknown;
  };
  const certDir = path.resolve('test/conformance/fixtures/soap/content-model');
  const cert = await readFile(path.join(certDir, 'test-cert.pem'), 'utf8'), key = await readFile(path.join(certDir, 'test-key.pem'), 'utf8');
  const {server: ntlm, exchanges} = ntlmOrigin();
  let calls = 0, wireError: unknown;
  const tls = createServer({cert, key, ca: cert, requestCert: true, rejectUnauthorized: true}, (req, res) => {
    void text(req).then(xml => {
      calls++;
      const peer = req.socket as TLSSocket;
      assert(peer.authorized);
      assert.equal(peer.getPeerCertificate().fingerprint256, new X509Certificate(cert).fingerprint256);
      assert.equal(req.method, 'POST');
      assert.equal(req.url, '/exchange');
      assert.match(req.headers['content-type'] ?? '', /application\/soap\+xml;.*action="urn:query"/);
      const tags = readWireElements(xml);
      assert.deepEqual(tags.map(tag => tag.name), ['{http://www.w3.org/2003/05/soap-envelope}Envelope',
        '{http://www.w3.org/2003/05/soap-envelope}Body', '{urn:workers:exchange}Request']);
      assert.equal(tags[2]!.text, 'ping');
      res.writeHead(200, {'content-type': 'application/soap+xml'}).end('<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope">' +
        '<s:Body><e:Reply xmlns:e="urn:workers:exchange">authenticated</e:Reply></s:Body></s:Envelope>');
    }).catch(error => {wireError = error; res.writeHead(500).end();});
  });
  try {
    const endpoint = 'https://' + await listen(tls) + '/exchange', ntlmUrl = 'http://' + await listen(ntlm) + '/ntlm';
    const bundle = path.join(app, 'dist');
    const modules = (await readdir(bundle, {recursive: true, withFileTypes: true})).filter(file => file.isFile() && /\.(json|wsdl|xsd)$/.test(file.name))
      .map(file => ({type: 'Data', path: path.join(file.parentPath, file.name)}));
    const summarize = (label: string, outcome: unknown) => {
      const trace = exchanges.splice(0);
      const sockets = [...new Set(trace.map(row => row.socket))];
      console.log(label, {outcome, steps: trace.map(row => [row.call, row.type, sockets.indexOf(row.socket) + 1]), validProof: trace.some(row => row.valid)});
      return trace;
    };
    const control = await NtlmClient({username: 'User', password: 'Password', domain: 'Domain', workstation: 'Owned'},
      {proxy: false, maxRedirects: 0, timeout: 5000}).get(ntlmUrl);
    assert.equal(control.status, 200);
    const nodeTrace = summarize('Node HTTP', control.status);
    assert.deepEqual(nodeTrace.map(row => row.type), [0, 1, 3]);
    assert(nodeTrace.at(-1)?.valid);
    assert.equal(new Set(nodeTrace.map(row => row.socket)).size, 1);
    for (const mode of ['no client certificate', 'untrusted origin', 'mutual TLS'] as const) {
      const network = {allow: ['127.0.0.1/32'], tlsOptions: {trustBrowserCas: false, trustedCertificates: mode === 'untrusted origin' ? [] : [cert],
        ...(mode === 'no client certificate' ? {} : {keypair: {privateKey: key, certificateChain: cert}})}};
      const runtime = new Miniflare(convertV4MiniflareOptions({cf: false, host: '127.0.0.1', port: 0, compatibilityDate: '2026-12-01',
        modulesRoot: bundle, modules: [{type: 'ESModule', path: path.join(bundle, 'auth-entry.js')}, ...modules],
        bindings: {SOAP_ENDPOINT: endpoint, NTLM_FIXTURE: ntlmUrl, FIXTURE_USER: 'User', FIXTURE_PASSWORD: 'Password',
          FIXTURE_DOMAIN: 'Domain', FIXTURE_WORKSTATION: 'Owned'}, serviceBindings: {PROBE_MTLS: {network}}}));
      try {
        const host = await runtime.ready;
        const reply = await fetch(new URL('/v1/exchange/Query', host), {method: 'POST', headers: {'content-type': 'application/json'},
          body: JSON.stringify('ping'), signal: AbortSignal.timeout(15_000)});
        const body: unknown = await reply.json();
        assert.ifError(wireError);
        if (mode === 'mutual TLS') {
          assert.equal(reply.status, 200, JSON.stringify(body)); assert.equal(body, 'authenticated'); assert.equal(calls, 1);
        } else {
          assert.equal(reply.status, 502); assert.equal(calls, 0);
        }
        console.log(mode + ': HTTP ' + reply.status + ', authenticated SOAP calls ' + calls);
        if (mode !== 'mutual TLS') continue;
        for (const route of ['/ntlm-http', '/ntlm-socket']) {
          const result = await fetch(new URL(route, host), {signal: AbortSignal.timeout(15_000)});
          assert.equal(result.status, 200, await result.clone().text());
          const outcome: unknown = await result.json();
          const trace = summarize(route, outcome);
          if (route === '/ntlm-socket' || outcome === 200) {
            assert.deepEqual(trace.map(row => row.type), [0, 1, 3]);
            assert(trace.at(-1)?.valid); assert.equal(outcome, 200);
            assert.equal(new Set(trace.map(row => row.socket)).size, 1);
          } else assert(trace.length > 0 && !trace.some(row => row.valid));
        }
        for (const inputs of [['single'], ['left', 'right']]) {
          const replies = await Promise.all(inputs.map(async input => {
            const response = await fetch(new URL('/ntlm-soap', host), {method: 'POST', headers: {'content-type': 'application/json'},
              body: JSON.stringify(input), signal: AbortSignal.timeout(15_000)});
            return {status: response.status, body: await response.json() as unknown};
          }));
          const trace = summarize('Checked SOAP NTLM', replies.map(reply => reply.status));
          assert.equal(new Set(trace.filter(row => row.type === 1).map(row => row.socket)).size, inputs.length);
          for (const [index, input] of inputs.entries()) {
            const steps = trace.filter(row => row.call === input);
            assert.deepEqual(steps.map(row => row.type), [0, 1, 3]);
            if (steps[2]!.valid) {
              assert.equal(steps[1]!.socket, steps[2]!.socket);
              assert.deepEqual(replies[index], {status: 200, body: 'authenticated'});
            }
            else {
              assert.equal(replies[index]!.status, 502);
              assert(steps[1]!.socket !== steps[2]!.socket, 'Identify the cause before attributing failure to connection affinity');
            }
          }
        }
      } finally {await runtime.dispose();}
    }
  } finally {
    for (const server of [tls, ntlm]) if (server.listening) {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    }
  }
}

try {
  await build();
  await verify();
  await rm(run, {recursive: true, maxRetries: 5, retryDelay: 100});
} catch (error) {
  console.error('Retained verification project at ' + run);
  throw error;
}
