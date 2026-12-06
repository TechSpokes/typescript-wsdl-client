/**
 * Emits an editable standalone host for the opt-in checked gateways.
 * @since 1.1.6
 * @constraints Physical source permission remains explicit; component endpoint restrictions are optional.
 */
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {checkedModuleLoad, checkedModulePath, hasModuleUrlDelimiters} from '../generation/checkedModulePath.js';
import {writeGeneratedSource} from '../generation/writeGeneratedSource.js';
import {loadRuntimeTemplate} from '../util/runtimeSource.js';
import type {DirectOperationSelector} from '../compiler/directOperation.js';

import type {GatewayTarget} from '../gateway/checkedWorker.js';

export interface GenerateCheckedAppOptions {
  readonly target?: GatewayTarget;
  readonly clientDir: string;
  readonly gatewayDir: string;
  readonly openapiFile: string;
  readonly appDir: string;
  readonly force?: boolean;
  readonly host?: string;
  readonly port?: number;
  readonly streaming?: boolean;
  readonly component: {
    readonly source: string;
    readonly capsules: Readonly<Record<string, string>>;
    readonly sourceResources: readonly {readonly uri: string; readonly file: string; readonly canonicalUri?: string; readonly contentType?: string}[];
    readonly sourceUri?: string;
    readonly sourceOrigins: readonly string[];
    readonly namespaceLocations?: readonly {readonly namespace: string; readonly location: string}[];
    readonly standardLibraries?: readonly string[];
    readonly recordSources?: readonly {readonly selector: DirectOperationSelector; readonly source: string}[];
    readonly branchSources?: readonly {readonly selector: DirectOperationSelector; readonly branch: string; readonly source: string}[];
  };
}

/**
 * Writes missing consumer-owned project files, preserving customizations unless forced.
 * @param options - Explicit paths, all generated artifacts located below appDir.
 * @returns Resolves after the scaffold has been written.
 * @throws If a path escapes the project or a required artifact cannot be read.
 * @sideEffects Creates project files without modifying generated client/gateway artifacts.
 */
export async function generateCheckedApp(options: GenerateCheckedAppOptions): Promise<void> {
  const root = path.resolve(options.appDir);
  const component = options.component;
  for (const file of [options.clientDir, options.gatewayDir, options.openapiFile]) {
    const rel = path.relative(root, path.resolve(file));
    if (rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel)) {
      throw new Error('Checked app outputs must be contained in appDir');
    }
  }
  const clientImport = checkedModulePath(root, path.join(options.clientDir, 'client.js'));
  const gatewayImport = checkedModulePath(root, path.join(options.gatewayDir, 'plugin.js'));
  const dynamicClient = hasModuleUrlDelimiters(clientImport);
  const dynamicGateway = hasModuleUrlDelimiters(gatewayImport);
  const spec = checkedModulePath(root, options.openapiFile);
  const ownPackage = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {version: string};
  const capsuleFiles = Object.fromEntries(Object.entries(component.capsules).map(([name, file]) => [name, checkedModulePath(root, file)]));
  const branched = !!component.branchSources?.length;
  const substitutions: Record<string, string> = {
    CLIENT_IMPORT: JSON.stringify(clientImport), GATEWAY_IMPORT: JSON.stringify(gatewayImport),
    HOST_IMPORTS: [
      ...(dynamicGateway ? [] : [`import gateway, {expectedOpenApiJson} from ${JSON.stringify(gatewayImport)};`]),
      dynamicClient ? `import type {Options} from ${JSON.stringify(clientImport)};`
        : `import {selection, type Options} from ${JSON.stringify(clientImport)};`,
    ].join('\n'),
    HOST_CLIENT_LOAD: dynamicClient ? `\n  const {selection} = ${checkedModuleLoad(clientImport)};` : '',
    HOST_GATEWAY_LOAD: dynamicGateway ? `\n    const {default: gateway, expectedOpenApiJson} = ${checkedModuleLoad(gatewayImport)};` : '',
    CAPSULE_FILES: JSON.stringify(capsuleFiles),
    SOURCE_RECORD: JSON.stringify(checkedModulePath(root, path.join(options.clientDir, 'source-resources.json'))),
    OPENAPI_FILE: JSON.stringify(spec),
    DEFAULT_HOST: JSON.stringify(options.host ?? '127.0.0.1'),
    DEFAULT_PORT: String(options.port ?? 3000),
    BRANCH_CONFIG: branched ? "\n  readonly branchSources?: Options['branchSources'];" : '',
    BRANCH_KEY: branched ? "'branchSources', " : '',
    BRANCH_GENERATED: branched ? '\n    ...(supplied.branchSources ? {branchSources: supplied.branchSources.map(record => ({...record, source: sourceFile(record.source)}))} : {}),' : '',
    BRANCH_OPTIONS: branched ? '\n    ...(config.branchSources ? {branchSources: config.branchSources} : {}),' : '',
    BRANCH_EXPLICIT: branched ? '\n    ...(supplied.branchSources ? {branchSources: supplied.branchSources.map(record => ({...record, source: path.resolve(base, record.source)}))} : {}),' : '',
  };
  // @constraints Filesystem names can contain marker text and replacement syntax.
  const render = (template: string) => loadRuntimeTemplate(template)
    .replace('__GENERATED_SOURCES__', () => loadRuntimeTemplate('checkedGatewaySources.tpl.txt').trimEnd())
    .replace(/__([A-Z]+(?:_[A-Z]+)*)__/g, (marker, key: string) => substitutions[key] ?? marker);
  if (options.target === 'cloudflare-workers') {
    const manifest = {
      name: 'checked-worker-gateway', version: '0.0.0', private: true, type: 'module', engines: {node: '>=24.0.0'},
      scripts: {
        config: 'node build-worker-config.ts',
        typecheck: 'npm run config && wrangler types --config .checked-wrangler.json && tsc --noEmit',
        build: 'npm run config && wrangler deploy --dry-run --config .checked-wrangler.json --outdir dist',
        dev: 'npm run config && wrangler dev --config .checked-wrangler.json',
        deploy: 'npm run config && wrangler deploy --config .checked-wrangler.json',
      },
      dependencies: {'@techspokes/typescript-wsdl-client': `^${ownPackage.version}`, axios: '^1.20.0', ajv: '^8.20.0'},
      devDependencies: {'@types/node': '^26.6.6', typescript: '^6.0.3', wrangler: '4.171.0'},
    };
    const spec = JSON.parse(fs.readFileSync(options.openapiFile, 'utf8')) as {
      'x-checked-model': {selection: {service: {namespace: string; local: string}; port: string}};
      paths: Record<string, unknown>;
    };
    const {service, port} = spec['x-checked-model'].selection;
    const basePath = path.posix.dirname(Object.keys(spec.paths)[0]!);
    const identity = JSON.stringify([service.namespace, service.local, port, basePath]);
    const suffix = createHash('sha256').update(identity).digest('hex').slice(0, 16);
    const label = service.local.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 38).replace(/^-|-$/g, '') || 'service';
    const settings = {name: `gateway-${label}-${suffix}`, main: 'worker.ts', compatibility_date: '2026-12-01',
      compatibility_flags: ['nodejs_compat'],
      ...(options.host === undefined && options.port === undefined ? {} : {dev: {ip: options.host, port: options.port}}),
      alias: {axios: './node_modules/axios/dist/node/axios.cjs'}};
    const config = {compilerOptions: {strict: true, target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler',
      lib: ['ES2022'], types: ['node'], skipLibCheck: true, noEmit: true}, include: ['worker.ts', 'worker-configuration.d.ts', 'build-worker-config.ts']};
    const json = (value: object) => JSON.stringify(value, null, 2) + '\n';
    fs.mkdirSync(root, {recursive: true});
    const files: Record<string, string> = {'worker.ts': render('checkedWorkerHost.tpl.txt'), 'build-worker-config.ts': render('checkedWorkerConfig.tpl.txt'),
      'package.json': json(manifest), 'tsconfig.json': json(config), 'worker-settings.json': json(settings),
      '.gitignore': 'node_modules/\ndist/\n.wrangler/\n.checked-wrangler.json\nworker-configuration.d.ts\n.dev.vars*\n',
      'README.md': '# Checked Workers gateway\n\nRun `npm install`, `npm run typecheck`, then `npm run dev`. Use `npm run build` for a local dry run.\n\n'
        + 'Edit worker-settings.json for Wrangler settings. The optional SOAP_ENDPOINT binding overrides the selected WSDL address. '
        + 'SOAP_UPSTREAM accepts the checked upstream profile with credential binding names. SOAP_HEADER_VALUES accepts a JSON object keyed by declared header ID. Store credentials and sensitive header values as Worker secrets. '
        + 'Set SOAP_BUFFERED_OPTIONS with timeoutMs or limits.maxBytes to bound buffered SOAP calls. '
        + 'To present a managed client certificate, declare SOAP_MTLS in mtls_certificates with its certificate_id. The selected SOAP endpoint must use HTTPS. '
        + (options.streaming ? 'For checked NDJSON streaming, set SOAP_ENDPOINT to the exact SOAP URL and optionally set SOAP_STREAM_OPTIONS with timeoutMs and limits. Stream operations require credential-free SOAP 1.1. '
          + 'When OpenAPI advertises `completionMarker`, require the final `{"complete":true}` line and a clean end of body. ' : '')
        + 'Run npm scripts to rebuild the data module list from the current checked source manifest. GET /openapi.json lists every generated POST route.\n'};
    for (const [name, body] of Object.entries(files)) {
      const file = path.join(root, name);
      if (!options.force && fs.existsSync(file)) continue;
      if (name.endsWith('.ts')) writeGeneratedSource(file, body, 'app');
      else fs.writeFileSync(file, body, 'utf8');
    }
    return;
  }
  const server = render('checkedGatewayHost.tpl.txt');
  const manifest = {
    name: 'checked-component-gateway', version: '0.0.0', private: true, type: 'module',
    engines: {node: '>=24.0.0'},
    scripts: {typecheck: 'tsc --noEmit', test: 'vitest run', build: 'tsc', start: 'node dist/server.js'},
    dependencies: {'@techspokes/typescript-wsdl-client': `^${ownPackage.version}`, ajv: '^8.20.0', fastify: '^5.12.8', soap: '^1.14.2'},
    devDependencies: {'@types/node': '^26.6.6', typescript: '^6.0.3', vitest: '^5.1.0'},
  };
  const files: Record<string, string> = {
    'package.json': JSON.stringify(manifest, null, 2) + '\n',
    'tsconfig.json': JSON.stringify({compilerOptions: {target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext',
      strict: true, esModuleInterop: true, skipLibCheck: true, rootDir: '.', outDir: 'dist', types: ['node']},
      include: ['**/*.ts'], exclude: ['dist', 'node_modules']}, null, 2) + '\n',
    'checked-gateway.example.json': JSON.stringify({host: options.host ?? '127.0.0.1', port: options.port ?? 3000}, null, 2) + '\n',
    '.gitignore': 'node_modules/\ndist/\nchecked-gateway.local.json\n' + (dynamicClient || dynamicGateway ? '.checked-scaffold-*/\n' : ''),
    'README.md': '',
  };
  files['README.md'] = `# Checked component gateway

This project uses native source qualification, structured mappings and SOAP validation. Each operation has its own client and capsule; the service router keeps binding and operation identities separate. Scalar facets, ordered occurrences and wildcard declaration membership remain native runtime checks.

## Install and run

Run from this directory:

\`\`\`bash
npm install
npm run typecheck
npm test
npm run build
\`\`\`

Run \`npm start\` with no configuration file for ordinary startup. Calls derive the selected WSDL address. To override it, create an optional \`checked-gateway.local.json\` containing \`{"endpoint":"https://your-owned-test-service/soap"}\`. Optional \`allowedEndpoints\` restricts the destination, and an explicit empty list denies all. Select the optional file in PowerShell:

\`\`\`powershell
$env:CHECKED_GATEWAY_CONFIG = 'checked-gateway.local.json'
npm start
\`\`\`

Health is at \`GET /health\`; all generated routes are listed at \`GET /openapi.json\`.

## Sources and security

Generated \`client/source-resources.json\` owns snapshot, alias and capsule bookkeeping under its explicit v2 format. The host loads its own records and checks canonical ownership and snapshot digests. The optional user file contains host, endpoint, trust and restriction choices. Paths resolve relative to that file. Missing snapshots refuse instead of fetching metadata or using capsule-embedded bytes.

Complete advanced source configurations remain supported: supply \`localSource\`, \`fileRoots\`, \`sourceResources\` and \`sourceOrigins\` together when selecting an explicit source, namespace mapping, companion source or capsule files. Omission preserves generated defaults; explicit empty origins, snapshots, libraries and endpoint restrictions stay restrictive. Incomplete advanced inputs refuse. Regeneration preserves consumer-owned host/config/test files unless their force option is deliberately selected.

The runtime reads physical sources independently and validates native requests, responses and declared faults. The selected address supplies routing intent on invocation; startup and generated tests make no business SOAP calls. HTTPS policies require verified TLS; \`caFile\` can supply a test CA without disabling certificate or hostname checks. Unsupported security requirements and capabilities refuse before dispatch. Optional \`timeoutMs\` and XML \`limits\` are caller controls; there is no implicit execution deadline or diagnostic work quota. Programmatic hosts can supply an \`AbortSignal\`.

Generated defaults retain the acquired standard-library and explicit companion-source decisions. Advanced callers may provide \`standardLibraries\` and \`recordSources\` explicitly; the latter pairs each outer selector with its independent physical companion WSDL. These contexts remain separate; the companion service is never invoked. OpenAPI records delivery and validation scope, including any declared companion exclusions.

## Ownership and evidence

Clients, per-operation capsules, copied source bytes, gateway files and OpenAPI are generator-owned. Server, package/configuration, this README and generated tests are consumer-owned scaffolds and are preserved unless force is selected. Optional \`capsuleFiles\` explicitly overrides per-operation artifact locations. Unknown controls and mismatched artifacts refuse.

Generated tests cover health, documentation and invalid-input refusal. They do not establish independent wire behavior, record interpretation or provider/business acceptance. WSDL supplies neither credentials nor business-value oracles; use separately specified owned-service fixtures for those checks.
`;
  if (options.streaming) files['README.md'] += `
## Checked streaming

Set \`allowedEndpoints\` to include the exact SOAP URL, including its query if present. A stream route uses the output format declared in OpenAPI. Read to clean EOF for NDJSON or to a complete JSON array. When OpenAPI advertises \`completionMarker\`, require the final \`{"complete":true}\` line as well. A transport abort indicates failed delivery.
`;
  if (component.branchSources?.length) files['README.md'] += `
## Application-error branches

This project explicitly qualifies independently sourced application-error grammars. The optional advanced \`branchSources\` array identifies each outer operation selector, configured branch ID and physical source. It follows the same explicit source permissions and relative-path rules as \`recordSources\`; an explicit empty array does not inherit generated defaults.

Successful data remains HTTP 200. A validated application error returns HTTP 502 with \`{kind: "application-error", branch, value}\`; \`value\` retains the complete error grammar's wrappers and attributes. SOAP Faults return HTTP 502 with \`kind: "soap-fault"\`. Refusals contain only their failure kind, rule and optional diagnostic. Vendor codes do not select branches or change HTTP status. Changed sources, selectors, paths or branch identities require qualification and regeneration of the complete matching artifact set.
`;
  fs.mkdirSync(root, {recursive: true});
  if (options.force || !fs.existsSync(path.join(root, 'server.ts'))) {
    writeGeneratedSource(path.join(root, 'server.ts'), server, 'app');
  }
  for (const [name, body] of Object.entries(files)) {
    const file = path.join(root, name);
    if (options.force || !fs.existsSync(file)) fs.writeFileSync(file, body, 'utf8');
  }
}
