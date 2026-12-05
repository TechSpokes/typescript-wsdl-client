import {readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';

export interface PackedTrial {
  readonly root: string;
  readonly consumer: string;
  readonly cli: string;
  readonly tarball: string;
  readonly npmCli: string;
  readonly run: (args: string[], cwd: string) => Promise<{stdout: string; stderr: string}>;
}

interface LocalWorker {
  ready: Promise<URL>;
  getInspectorURL(): Promise<URL>;
  dispose(): Promise<void>;
}

export async function buildProbe(trial: PackedTrial, project: string, entry: string, config: string, bundle: string) {
  const tsconfig = path.join(project, entry + '.tsconfig.json');
  await writeFile(tsconfig, JSON.stringify({extends: './tsconfig.json', include: [], files: [entry + '.ts', 'worker-configuration.d.ts']}));
  await trial.run([path.join(project, 'node_modules/typescript/bin/tsc'), '-p', tsconfig], project);
  await trial.run([path.join(project, 'node_modules/wrangler/bin/wrangler.js'), 'deploy', '--dry-run', '--config', config, '--outdir', bundle], project);
}

/** Runs the output of the consumer's Wrangler dry run with optional local egress trust. */
export async function startPackedWorker(project: string, endpoint: string, options: {
  bundle?: string; configName?: string; trustedCertificate?: string; inspector?: boolean; bindings?: Record<string, unknown>;
  certificateNetwork?: {trustedCertificates: string[]; keypair?: {certificateChain: string; privateKey: string}};
} = {}): Promise<LocalWorker> {
  const {bundle = 'dist', configName = '.checked-wrangler.json', trustedCertificate, bindings} = options;
  const require = createRequire(path.join(project, 'package.json'));
  const {Miniflare, convertV4MiniflareOptions} = require('miniflare') as {
    Miniflare: new (options: unknown) => LocalWorker;
    convertV4MiniflareOptions(options: object): unknown;
  };
  const config = JSON.parse(await readFile(path.join(project, configName), 'utf8')) as {
    compatibility_date: string; main: string; rules: {type: string; globs: string[]}[];
  };
  const modulesRoot = path.join(project, bundle);
  const files = config.rules.filter(rule => rule.type === 'Data').flatMap(rule => rule.globs);
  const gateway = {
    name: options.inspector ? 'stream-trial' : 'gateway', compatibilityDate: config.compatibility_date,
    modulesRoot, bindings: {...bindings, SOAP_ENDPOINT: endpoint},
    ...(options.certificateNetwork && {serviceBindings: {SOAP_MTLS: {network: {allow: ['127.0.0.1/32'],
      tlsOptions: {trustBrowserCas: false, ...options.certificateNetwork}}}}}),
    modules: [{type: 'ESModule', path: path.join(modulesRoot, path.parse(config.main).name + '.js')},
      ...files.map(file => ({type: 'Data', path: path.join(modulesRoot, file)}))],
  };
  // Miniflare exposes native network services as bindings. This local relay only forwards the request.
  const workers = trustedCertificate === undefined ? [gateway] : [{...gateway, outboundService: 'fixture-egress'}, {
    name: 'fixture-egress', compatibilityDate: config.compatibility_date, modules: true,
    script: 'export default { fetch(request, env) { return env.NETWORK.fetch(request); } };',
    serviceBindings: {NETWORK: {network: {allow: ['127.0.0.1/32'],
      tlsOptions: {trustBrowserCas: true, trustedCertificates: trustedCertificate ? [trustedCertificate] : []}}}},
  }];
  return new Miniflare(convertV4MiniflareOptions({cf: false, host: '127.0.0.1', port: 0,
    ...(options.inspector ? {inspectorPort: 0, inspectorHost: '127.0.0.1'} : {}), workers}));
}
