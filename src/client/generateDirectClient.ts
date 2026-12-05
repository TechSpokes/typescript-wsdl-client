import {directLimit} from '../compiler/directExecutionPolicy.js';
import {COMPONENT_SOAP11_ONE_WAY_CLIENT_RUNTIME_VERSION, COMPONENT_SOAP12_ONE_WAY_CLIENT_RUNTIME_VERSION} from './directClientVersion.js';
import {DIRECT_CLIENT_RUNTIME_VERSION, DIRECT_CLIENT_RUNTIME_REPAIR, COMPONENT_SOAP11_CLIENT_RUNTIME_VERSION, COMPONENT_CLIENT_RUNTIME_REPAIR, COMPONENT_SOAP12_CLIENT_RUNTIME_VERSION} from './directClientVersion.js';
/** Native-plan generator consumed by the opt-in checked pipeline. */
import {checkSemanticBudget} from '../compiler/semanticBudget.js';
import {writeFileSync} from 'node:fs';
import path from 'node:path';
import {writeCheckedArtifact, type CheckedArtifactWriter} from '../generation/checkedArtifactFiles.js';
import {inspectDirectOperation} from '../compiler/directOperation.js';
import {inspectDirectValueMapping, inspectComponentValueMapping} from '../compiler/directValues.js';
import type {DirectValueMapping} from '../compiler/directValues.js';
import {checkDirectSourceCompatibility, createDirectSourceCapsule, componentSourceCapsuleBytes, inspectReconstructedComponentSource, inspectComponentSourceService} from '../compiler/directSourceCapsule.js';
import type {ReconstructedDirectSource, ReconstructedComponentSource, DirectCapsuleFailure} from '../compiler/directSourceCapsule.js';
import {lowerComponentShape} from '../generation/componentShape.js';
import type {ResolverUsage, SemanticBudget} from '../compiler/semanticBudget.js';
import {composeGeneratedSource, resolvePreamble} from '../generation/preamble.js';
import {inspectComponentResponseBranches} from '../compiler/componentResponseBranches.js';
import {COMPONENT_SOAP11_BRANCH_CLIENT_RUNTIME_VERSION, COMPONENT_SOAP12_BRANCH_CLIENT_RUNTIME_VERSION} from './directClientVersion.js';
import {componentServiceHeaderRouting} from '../generation/componentServiceHeaders.js';
import {documentationComment, sourceDocumentation} from '../generation/sourceDocumentation.js';
import {WSDL_NAMESPACE} from '../loader/orderedSyntax.js';
import {COMPONENT_STREAM_RUNTIME_VERSION, streamArtifactCapsule, type ComponentStreamPlan} from '../compiler/componentStreamPlan.js';

const MAX_SOURCE_BYTES = 512 * 1024;
const generatedArtifacts = new WeakMap<object, SemanticBudget>();
const componentArtifactOwners = new WeakMap<GeneratedComponentClient, ReconstructedComponentSource>();
export interface GeneratedDirectClient {
  readonly kind: 'generated-direct-client'; readonly source: string; readonly capsule: Uint8Array;
  readonly admitted: false; readonly usage: ResolverUsage;
}
/** Roles are separate declarations, so equal local names never merge namespace identities. */
export function generateDirectClient(expected: ReconstructedDirectSource, signal?: AbortSignal): GeneratedDirectClient | DirectCapsuleFailure {
  const {budget} = inspectDirectOperation(expected.contract).context;
  const failure = (kind: DirectCapsuleFailure['kind'], rule: string): DirectCapsuleFailure => ({kind, rule,
    repair: 'Regenerate matched internal direct artifacts from an explicitly authorized source.', usage: Object.freeze({...budget.usage()})});
  try {
    const compatible = checkDirectSourceCompatibility(expected, expected.contract, expected.selection, signal);
    if (compatible.kind !== 'compatible-direct') return compatible;
    const capsule = createDirectSourceCapsule(expected.contract, expected.selection, signal);
    if (capsule.kind !== 'direct-capsule') return capsule;
    // Bound every variable emission before building strings. Six bytes per UTF-16
    // unit covers JSON escapes; fixed per-slot/role costs cover TypeScript syntax.
    let bound = 16_384 + Math.ceil(capsule.bytes.byteLength / 3) * 4;
    for (const mapping of expected.mappings) {
      inspectDirectValueMapping(mapping, expected.contract);

      if (mapping.direction.kind === 'fault') bound += mapping.direction.name.length * 6 + 512;
      for (const slot of mapping.slots) bound += 256 + slot.element.name.local.length * 6;
    }
    const selector = expected.contract.selector;
    bound += 6 * (selector.operation.length * 2 + selector.portType.namespace.length + selector.portType.local.length
      + selector.binding.namespace.length + selector.binding.local.length + expected.selection.service.namespace.length
      + expected.selection.service.local.length + expected.selection.port.length);
    if (bound > directLimit(budget, MAX_SOURCE_BYTES)) return failure('resource-limit', 'generated-source-byte-limit');

    const literal = (text: string): string => JSON.stringify(text).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    const primitive = (name: string): string => {
      if (name === 'string') return 'string';
      if (name === 'boolean') return 'boolean';
      if (name === 'int') return 'number';
      throw new TypeError('Unsupported native scalar plan');
    };
    const shape = (supplied: DirectValueMapping): string => {
      const mapping = inspectDirectValueMapping(supplied, expected.contract);
      if (mapping.rootBuiltin) return primitive(mapping.rootBuiltin.local);
      if (!mapping.slots.length) return 'Readonly<Record<string, never>>';
      return '{\n' + mapping.slots.map(slot => {
        if (signal?.aborted) throw new Error('cancelled');

        const item = primitive(slot.builtin.local), {min, max} = slot.particle.occurs;
        const type = max === 'unbounded' ? min === '1' ? `readonly [${item}, ...${item}[]]` : `readonly ${item}[]` : item;
        return `  readonly ${literal(slot.element.name.local)}${max === '1' && min === '0' ? '?' : ''}: ${type};`;
      }).join('\n') + '\n}';
    };
    const mappings = expected.mappings;
    const input = mappings.find(m => m.direction.kind === 'input')!;
    const output = mappings.find(m => m.direction.kind === 'output')!;
    const faults = mappings.filter(m => m.direction.kind === 'fault');
    const lines = [
      '// Checked direct client; inject checkedDirectRuntimeV1 from the package root.',
      '// Opt-in preview binding supports only the documented direct grammar.',
      '// Static number types require native int32 validation; native checks enforce exact shapes.',
      `export type Request = ${shape(input)};`,
      `export type Response = ${shape(output)};`,
      ...faults.map((m, i) => `export type Fault_${i} = ${shape(m)};`),
      'export interface Usage { readonly nodes: number; readonly work: number }',
      'export interface Name { readonly namespace: string; readonly local: string }',
      'export interface Options {',
      '  readonly localSource: string; readonly fileRoots: readonly string[]; readonly capsule: Uint8Array;',
      '  readonly soap: { readonly service: Name; readonly port: string; readonly endpoint: string;',
      '    readonly allowEndpoint: (endpoint: URL) => boolean; readonly signal?: AbortSignal;',
      '    readonly timeoutMs?: number; readonly capabilities?: readonly string[];',
      '    readonly limits?: { readonly maxBytes?: number; readonly maxDepth?: number; readonly maxNodes?: number; readonly maxText?: number } };',
      '}',
      'export interface Failure {',
      '  readonly kind: "incompatible-artifact" | "unsupported" | "missing-authority" | "resource-limit" | "cancelled" | "inconclusive" | "invalid-schema" | "scalar-invalid" | "value-invalid" | "xml-invalid" | "mismatch" | "transport" | "protocol";',
      '  readonly rule: string; readonly repair?: string; readonly usage: Usage; readonly diagnostic?: import("@techspokes/typescript-wsdl-client").CheckedPayloadDiagnostic;',
      '}',
      'export interface NativeSuccess { readonly kind: "soap-response" | "soap-fault"; readonly value: unknown;',
      '  readonly admitted: false; readonly status: number; readonly usage: Usage; readonly responseBytes: Uint8Array;',
      '  readonly fault?: { readonly name: string; readonly code: Name; readonly string: string; readonly actor?: string }; }',
      `export interface Runtime { readonly version: ${literal(DIRECT_CLIENT_RUNTIME_VERSION)}; execute(expectedBase64: string, input: unknown, options: Options, version: ${literal(DIRECT_CLIENT_RUNTIME_VERSION)}): Promise<Failure | NativeSuccess> }`,
      'type Common = { readonly admitted: false; readonly status: number; readonly usage: Usage; readonly responseBytes: Uint8Array };',
      'export type DeclaredFault = ' + (faults.length ? faults.map((m, i) => {
        if (m.direction.kind !== 'fault') throw new TypeError('fault direction');
        return `(Common & { readonly kind: "soap-fault"; readonly value: Fault_${i}; readonly fault: { readonly name: ${literal(m.direction.name)}; readonly code: Name; readonly string: string; readonly actor?: string } })`;
      }).join(' | ') : 'never') + ';',
      'export type Result = Failure | (Common & { readonly kind: "soap-response"; readonly value: Response }) | DeclaredFault;',
      `const capsule = ${literal(Buffer.from(capsule.bytes).toString('base64'))};`,
      'export const expectedCapsuleBase64 = capsule;',
      `export const selection = ${literal(JSON.stringify({selector: expected.contract.selector, ...expected.selection}))};`,
      'export function createClient(runtime: Runtime) {',
      '  return Object.freeze({',
      `    [${literal(expected.contract.selector.operation)}]: async (input: Request, options: Options): Promise<Result> => {`,
      `      if (runtime.version !== ${literal(DIRECT_CLIENT_RUNTIME_VERSION)}) return {kind: "incompatible-artifact", rule: "generated-runtime-version", repair: ${literal(DIRECT_CLIENT_RUNTIME_REPAIR)}, usage: {nodes: 0, work: 0}};`,
      '      // The installed native binding pins the literal capsule before issuing fresh authority.',
      `      return await runtime.execute(capsule, input, options, ${literal(DIRECT_CLIENT_RUNTIME_VERSION)}) as Result;`,
      '    },',
      '  });',
      '}',
      '',
    ];
    const source = composeGeneratedSource(lines.join('\n'), resolvePreamble('direct-client'));
    if (Buffer.byteLength(source) > directLimit(budget, MAX_SOURCE_BYTES)) return failure('resource-limit', 'generated-source-byte-limit');
    if (signal?.aborted) return failure('cancelled', 'cooperative-cancellation');

    const result = Object.freeze({kind: 'generated-direct-client' as const, source, capsule: capsule.bytes, admitted: false as const, usage: Object.freeze({...budget.usage()})});
    generatedArtifacts.set(result, budget);
    return result;
  } catch (error) {
    if (budget.exhausted()) return failure('resource-limit', 'request-budget');
    if (signal?.aborted) return failure('cancelled', 'cooperative-cancellation');
    throw error;
  }
}
/** Only authentic bounded artifacts may be written; prior semantic failure remains terminal. */
export function writeDirectClient(file: string, generated: GeneratedDirectClient | GeneratedComponentClient): void {
  const budget = generatedArtifacts.get(generated);
  if (!budget) throw new TypeError('Authentic generated artifact required');
  checkSemanticBudget(budget);
  writeFileSync(file, generated.source, 'utf8');
}

export interface GeneratedComponentClient {
  readonly kind: 'generated-component-client'; readonly source: string; readonly capsule: Uint8Array;
  readonly admitted: false; readonly usage: ResolverUsage;
}
/** Emit recursive component types and the existing checked runtime injection protocol.
 * @remarks Native reconstruction and mappings remain authoritative; generated TypeScript is a static description.
 * @returns An authentic writable artifact, or explicit refusal. No legacy catalog or saved report is consumed.
 * @throws TypeError For copied/foreign reconstruction handles. Caller cancellation returns a refusal.
 */
export async function generateComponentClient(expected: ReconstructedComponentSource, signal?: AbortSignal, stream?: ComponentStreamPlan): Promise<GeneratedComponentClient | DirectCapsuleFailure> {
  inspectReconstructedComponentSource(expected);
  const {context: {budget}, operationSyntax} = inspectDirectOperation(expected.contract);
  const failure = (kind: DirectCapsuleFailure['kind'], rule: string): DirectCapsuleFailure => ({kind, rule,
    repair: COMPONENT_CLIENT_RUNTIME_REPAIR, usage: Object.freeze({...budget.usage()})});
  const check = () => {checkSemanticBudget(budget); if (signal?.aborted) throw new Error('cancelled');};
  try {
    check();
    const nativeCapsule = componentSourceCapsuleBytes(expected, signal);
    const capsule = {bytes: stream ? streamArtifactCapsule(nativeCapsule, stream) : nativeCapsule};
    const operationDoc = sourceDocumentation([operationSyntax], WSDL_NAMESPACE, amount => {check(); budget.chargeWork(amount);});
    const literal = (value: unknown): string => JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    const mappings = expected.mappings;
    const input = mappings.find(mapping => mapping.direction.kind === 'input')!;
    const output = mappings.find(mapping => mapping.direction.kind === 'output')!;
    const request = lowerComponentShape(expected.contract, input, 'Request', check);
    const oneWay = expected.contract.pattern === 'one-way';
    const response = oneWay ? {type: 'never', declarations: []} : lowerComponentShape(expected.contract, output, 'Response', check);
    const faults = mappings.filter(mapping => mapping.direction.kind === 'fault').map((mapping, index) => ({mapping,
      shape: lowerComponentShape(expected.contract, mapping, `Fault_${index}`, check)}));
    const headers = mappings.filter(mapping => mapping.direction.kind === 'header').map((mapping, index) => ({mapping,
      declaration: expected.contract.headers!.find(header => mapping.direction.kind === 'header' && header.id === mapping.direction.id)!,
      shape: lowerComponentShape(expected.contract, mapping, `Header_${index}`, check)}));
    const errors = expected.responseBranches ? inspectComponentResponseBranches(expected.responseBranches).errors.map((branch, index) => ({id: branch.id,
      shape: lowerComponentShape(branch.contract, branch.mapping, `ApplicationError_${index}`, check)})) : [];
    const grouped = mappings.some(mapping => mapping.kind === 'component-mapping'
      && inspectComponentValueMapping(mapping,expected.contract).applicationGroups);
    const declarations = grouped ? [...new Set([...request.declarations,...response.declarations,...faults.flatMap(({shape})=>shape.declarations)]),
      `export type Request = ${request.type};`, `export type Response = ${response.type};`,
      ...faults.map(({shape},index)=>`export type Fault_${index} = ${shape.type};`)] : [
      ...request.declarations, `export type Request = ${request.type};`,
      ...response.declarations, `export type Response = ${response.type};`,
      ...faults.flatMap(({shape}, index) => [...shape.declarations, `export type Fault_${index} = ${shape.type};`])];
    const soap12 = expected.contract.binding.version === '1.2';
    const runtimeVersion = oneWay ? soap12 ? COMPONENT_SOAP12_ONE_WAY_CLIENT_RUNTIME_VERSION : COMPONENT_SOAP11_ONE_WAY_CLIENT_RUNTIME_VERSION : expected.responseBranches
      ? soap12 ? COMPONENT_SOAP12_BRANCH_CLIENT_RUNTIME_VERSION : COMPONENT_SOAP11_BRANCH_CLIENT_RUNTIME_VERSION
      : soap12 ? COMPONENT_SOAP12_CLIENT_RUNTIME_VERSION : COMPONENT_SOAP11_CLIENT_RUNTIME_VERSION;
    const lines = [
      `// Checked component client; inject ${oneWay ? soap12 ? 'checkedComponentRuntimeV7' : 'checkedComponentRuntimeV6' : expected.responseBranches ? soap12 ? 'checkedComponentRuntimeV5' : 'checkedComponentRuntimeV4' : soap12 ? 'checkedComponentRuntimeV2' : 'checkedComponentRuntimeV3'} from the package root.`,
      '// Scalar facets, ordered occurrence correlation and wildcard membership remain native runtime duties.',
      ...declarations,
      ...headers.flatMap(({shape}, index) => [...shape.declarations, `export type Header_${index} = ${shape.type};`]),
      'export type RequestHeaders = {' + headers.map(({declaration}, index) => declaration.direction === 'input' && declaration.kind === 'header'
        ? `readonly ${literal(declaration.id)}: Header_${index}` : '').filter(Boolean).join('; ') + '};',
      'export type ResponseHeaders = {' + headers.map(({declaration}, index) => declaration.direction === 'output' && declaration.kind === 'header'
        ? `readonly ${literal(declaration.id)}?: Header_${index}` : '').filter(Boolean).join('; ') + '};',
      'export type HeaderFaults = {' + headers.map(({declaration}, index) => declaration.direction === 'output' && declaration.kind === 'header-fault'
        ? `readonly ${literal(declaration.id)}?: Header_${index}` : '').filter(Boolean).join('; ') + '};',
      ...errors.flatMap(({shape}, index) => [...shape.declarations, `export type ApplicationError_${index} = ${shape.type};`]),
      'export interface Usage {readonly nodes: number; readonly work: number}',
      'export interface Name {readonly namespace: string; readonly local: string}',
      'export interface HttpObservation {readonly status: number; readonly headers: Readonly<Record<string, readonly string[]>>}',
      ...(soap12 ? ['export interface Soap12Fault {readonly version: "1.2"; readonly code: Name; readonly subcodes: readonly Name[]; readonly reasons: readonly {readonly lang: string; readonly text: string}[]; readonly string: string; readonly node?: string; readonly role?: string}'] : []),
      'export interface Options {',
      '  readonly localSource: string; readonly fileRoots: readonly string[]; readonly capsule: Uint8Array;',
      '  readonly sourceResources: readonly {readonly uri: string; readonly file: string; readonly canonicalUri?: string; readonly contentType?: string}[]; readonly sourceOrigins: readonly string[];',
      '  readonly sourceUri?: string;',
      '  readonly namespaceLocations?: readonly {readonly namespace: string; readonly location: string}[];',
      '  readonly standardLibraries?: readonly string[];',
      '  readonly recordSources?: readonly {readonly selector: {readonly portType: Name; readonly binding: Name; readonly operation: string}; readonly source: string}[];',
      ...(expected.responseBranches ? ['  readonly branchSources?: readonly {readonly selector: {readonly portType: Name; readonly binding: Name; readonly operation: string}; readonly branch: string; readonly source: string}[];'] : []),
      '  readonly soap: {readonly service: Name; readonly port: string; readonly endpoint?: string;',
      '    readonly allowEndpoint?: (endpoint: URL) => boolean; readonly signal?: AbortSignal; readonly timeoutMs?: number;',
      '    readonly capabilities?: readonly string[]; readonly ca?: string; readonly httpResponseHeaders?: readonly string[];',
      '    readonly upstream?: import("@techspokes/typescript-wsdl-client").UpstreamSecurityConfig;',
      '    readonly workerClientCertificate?: {readonly kind: "cloudflare-mtls"};',
      '    readonly headerValues?: RequestHeaders;',
      '    readonly headerProcessors?: import("@techspokes/typescript-wsdl-client").ComponentHeaderProcessors;',
      '    readonly limits?: {readonly maxBytes?: number; readonly maxDepth?: number; readonly maxNodes?: number; readonly maxText?: number}};',
      '}',
      'export interface Failure {readonly kind: "incompatible-artifact" | "unsupported" | "missing-authority" | "resource-limit" | "cancelled" | "inconclusive" | "invalid-schema" | "scalar-invalid" | "value-invalid" | "xml-invalid" | "mismatch" | "transport" | "protocol";',
      '  readonly http?: HttpObservation; readonly rule: string; readonly repair?: string; readonly phase?: "input" | "response"; readonly usage: Usage; readonly diagnostic?: import("@techspokes/typescript-wsdl-client").CheckedPayloadDiagnostic}',
      `export interface NativeSuccess {readonly kind: "soap-header-fault" | ${oneWay ? '"soap-acknowledgement" | "soap-fault"' : '"soap-response" | "soap-fault"'}${expected.responseBranches ? ' | "application-error"; readonly branch?: string' : ''}; readonly value?: unknown; readonly admitted: false;`,
      '  readonly headerFaults?: HeaderFaults; readonly headerValues?: ResponseHeaders; readonly processedHeaders?: readonly string[];',
      '  readonly http?: HttpObservation; readonly status: number; readonly usage: Usage; readonly responseBytes: Uint8Array;',
      '  readonly fault?: {readonly name?: string; readonly code: Name; readonly string: string; readonly actor?: string}}',
      `export interface Runtime {readonly version: ${literal(runtimeVersion)}; execute(expectedBase64: string, input: unknown, options: Options, version: ${literal(runtimeVersion)}): Promise<Failure | NativeSuccess>}`,
      'type Common = {readonly http?: HttpObservation; readonly admitted: false; readonly status: number; readonly usage: Usage; readonly responseBytes: Uint8Array; readonly headerValues?: ResponseHeaders; readonly processedHeaders?: readonly string[]};',
      oneWay ? 'export type Result = Failure | (Common & {readonly kind: "soap-acknowledgement"; readonly value?: never; readonly decoded?: never; readonly fault?: never; readonly branch?: never})'
        : 'export type Result = Failure | (Common & {readonly kind: "soap-response"; readonly value: Response})',
      ...errors.map(({id}, index) => `  | (Common & {readonly kind: "application-error"; readonly branch: ${literal(id)}; readonly value: ApplicationError_${index}})`),
      '  | (Common & {readonly kind: "soap-header-fault"; readonly headerFaults: HeaderFaults; readonly value?: never})',
      ...faults.map(({mapping}, index) => {
        if (mapping.direction.kind !== 'fault') throw new TypeError('Native fault mapping required');
        return soap12 ? `  | (Common & {readonly kind: "soap-fault"; readonly value: Fault_${index}; readonly fault: Soap12Fault & {readonly name: ${literal(mapping.direction.name)}}})`
          : `  | (Common & {readonly kind: "soap-fault"; readonly value: Fault_${index}; readonly fault: {readonly name: ${literal(mapping.direction.name)}; readonly code: Name; readonly string: string; readonly actor?: string}})`;
      }),
      soap12 ? '  | (Common & {readonly kind: "soap-fault"; readonly value?: never; readonly fault: Soap12Fault & {readonly name?: never}})'
        : '  | (Common & {readonly kind: "soap-fault"; readonly value?: never; readonly fault: {readonly version: "1.1"; readonly name?: never; readonly code: Name; readonly string: string; readonly actor?: string}})',
      ';',
      `export const expectedCapsuleBase64 = ${literal(Buffer.from(capsule.bytes).toString('base64'))};`,
      `export const selection = ${literal(JSON.stringify({selector: expected.contract.selector, ...expected.selection}))};`,
      'export function createClient(runtime: Runtime) {',
      '  return Object.freeze({',
      ...(operationDoc ? ['    ' + documentationComment(operationDoc)] : []),
      `    [${literal(expected.contract.selector.operation)}]: async (input: Request, options: Options): Promise<Result> => {`,
      `      if (runtime.version !== ${literal(runtimeVersion)}) return {kind: "incompatible-artifact", rule: "generated-runtime-version", repair: ${literal(COMPONENT_CLIENT_RUNTIME_REPAIR)}, usage: {nodes: 0, work: 0}};`,
      `      return await runtime.execute(expectedCapsuleBase64, input, options, ${literal(runtimeVersion)}) as Result;`,
      '    },', '  });', '}', '',
    ];
    if (stream) {
      const item = lowerComponentShape(stream.contract, output, 'StreamItem', check, stream.item);
      const operation = literal(expected.contract.selector.operation);
      lines.push(...item.declarations, `export type StreamItem = ${item.type};`,
        `export const streamSelection = ${literal(stream.spec)} as const;`,
        'type StreamRuntime = typeof import("@techspokes/typescript-wsdl-client").checkedComponentStreamRuntimeV1;',
        'export type StreamOptions = Omit<Options, "soap"> & {readonly soap: Options["soap"] & {readonly limits?: import("@techspokes/typescript-wsdl-client").CheckedStreamXmlLimits}};',
        'export function createStreamClient(runtime: StreamRuntime) {',
        '  return Object.freeze({',
        `    [${operation}]: (input: Request, options: StreamOptions): import("@techspokes/typescript-wsdl-client").CheckedStream<StreamItem> => {`,
        `      if (!runtime || runtime.version !== ${literal(COMPONENT_STREAM_RUNTIME_VERSION)} || typeof runtime.open !== "function") {`,
        '        const rule = "generated-stream-runtime-version";',
        '        return {records: {async *[Symbol.asyncIterator]() {throw new TypeError(rule);}},',
        '          completion: Promise.resolve({kind: "incompatible-artifact", rule, usage: {nodes: 0, work: 0}}), cancel() {}};',
        '      }',
        `      return runtime.open<StreamItem>(expectedCapsuleBase64, input, options, ${literal(COMPONENT_STREAM_RUNTIME_VERSION)});`,
        '    },',
        '  });', '}', '');
    }
    const source = composeGeneratedSource(lines.join('\n'), resolvePreamble('direct-client'));
    if (Buffer.byteLength(source) > directLimit(budget, MAX_SOURCE_BYTES)) return failure('resource-limit', 'generated-source-byte-limit');
    check();
    const artifact: GeneratedComponentClient = Object.freeze({kind: 'generated-component-client', source, capsule: capsule.bytes,
      admitted: false, usage: Object.freeze({...budget.usage()})});
    generatedArtifacts.set(artifact, budget); componentArtifactOwners.set(artifact, expected); return artifact;
  } catch (error) {
    if (budget.exhausted()) return failure('resource-limit', 'request-budget');
    if (signal?.aborted) return failure('cancelled', 'cooperative-cancellation');
    throw error;
  }
}

/** Emit a service client index and per-operation native artifacts using the existing component emitter.
 * @remarks All operation artifacts are prepared before writing. The index contains no source authority.
 * @returns Generator-owned relative capsule paths, keyed by exact operation name.
 * @throws For foreign/mixed native operations, refused generation, cancellation or filesystem failure.
 */
export async function writeComponentServiceClient(expected: readonly ReconstructedComponentSource[], directory: string, signal?: AbortSignal,
  prepared?: readonly GeneratedComponentClient[], write: CheckedArtifactWriter = writeCheckedArtifact,
  streams?: ReadonlyMap<ReconstructedComponentSource, ComponentStreamPlan>):
  Promise<Readonly<Record<string, string>>> {
  const operations = inspectComponentSourceService(expected);
  const generated: GeneratedComponentClient[] = [];
  if (prepared && prepared.length !== operations.length) throw new TypeError('Prepared operation artifacts must match the service');
  for (const [index, operation] of operations.entries()) {
    const artifact = prepared?.[index] ?? await generateComponentClient(operation, signal, streams?.get(operation));
    if (artifact.kind !== 'generated-component-client') throw new Error(`Checked client refused: ${artifact.kind}: ${artifact.rule}`);
    if (componentArtifactOwners.get(artifact) !== operation) throw new TypeError('Prepared client belongs to another native operation');
    generated.push(artifact);
  }
  const files: Record<string, string> = Object.create(null) as Record<string, string>;
  const lines = operations.flatMap((_, index) => [
    `import {createClient as operation_${index}} from './operations/${index}/client.js';`,
    `export * as Operation_${index} from './operations/${index}/client.js';`,
  ]);
  if (streams?.size) {
    const selected = operations.flatMap((operation, index) => streams.has(operation) ? [index] : []);
    lines.push(...selected.map(index => `import {createStreamClient as stream_${index}} from './operations/${index}/client.js';`),
      'export function createStreamClient(runtime: typeof import("@techspokes/typescript-wsdl-client").checkedComponentStreamRuntimeV1) {',
      '  return Object.freeze({', ...selected.map(index => `    ...stream_${index}(runtime),`), '  });', '}');
  }
  const branched = operations.some(operation => operation.responseBranches || operation.contract.pattern === 'one-way');
  const binding = (operation: ReconstructedComponentSource) => `${operation.contract.binding.version}:${operation.contract.pattern ?? 'request-response'}:${!!operation.responseBranches}`;
  const mixed = branched && operations.some(operation => binding(operation) !== binding(operations[0]!));
  const hasHeaders = operations.some(operation => operation.contract.headers?.length);
  if (mixed && !hasHeaders) lines.push("import {types} from 'node:util';");
  if (branched || hasHeaders) lines.push(...operations.map((_, index) => `import type {Runtime as Runtime_${index}, Options as Options_${index}} from './operations/${index}/client.js';`));
  lines.push(...(branched || hasHeaders ? [
    `export type Options = Omit<${operations.map((_, index) => `Options_${index}`).join(' & ')}, 'capsule'>;`,
    mixed ? `export type Runtime = {${operations.map((operation, index) => `readonly ${JSON.stringify(operation.contract.selector.operation)}: Runtime_${index}`).join('; ')}};`
      : 'export type Runtime = Runtime_0;',
  ] : ["import type {Runtime, Options as OperationOptions} from './operations/0/client.js';", "export type Options = Omit<OperationOptions, 'capsule'>;"]),
    `export const selection = ${JSON.stringify(JSON.stringify(operations[0]!.selection))};`,
    ...(hasHeaders ? componentServiceHeaderRouting(operations.map(operation => ({
      values: operation.contract.headers?.filter(header => header.direction === 'input' && header.kind === 'header').map(header => header.id) ?? [],
      processors: operation.contract.headers?.filter(header => header.direction === 'output').map(header => header.id) ?? [],
    }))) : mixed ? [
      '// @constraints Only branchSources is service-owned; preserve all other fields for retained runtime validation.',
      'function retainedOptions<T extends object>(options: T): T {',
      "  if (!options || typeof options !== 'object' || types.isProxy(options) || ![Object.prototype, null].includes(Object.getPrototypeOf(options) as object | null)) return options;",
      '  const descriptors = Object.getOwnPropertyDescriptors(options);',
      "  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || !Object.hasOwn(descriptors[key]!, 'value'))) return options;",
      '  delete descriptors.branchSources;',
      '  return Object.create(Object.getPrototypeOf(options), descriptors) as T;',
      '}',
    ] : []),
    'export function createClient(runtime: Runtime) {',
    ...operations.flatMap((operation, index) => hasHeaders || mixed && !operation.responseBranches
      ? [`  const retained_${index} = operation_${index}(${mixed ? `runtime[${JSON.stringify(operation.contract.selector.operation)}]` : 'runtime'});`] : []),
    '  return Object.freeze({',
    ...operations.map((operation, index) => hasHeaders
      ? `    [${JSON.stringify(operation.contract.selector.operation)}]: (input: Parameters<typeof retained_${index}[${JSON.stringify(operation.contract.selector.operation)}]>[0], options: Options & {readonly capsule: Uint8Array}) => retained_${index}[${JSON.stringify(operation.contract.selector.operation)}](input, serviceOperationOptions(options, ${index}, ${mixed && !operation.responseBranches})),`
      : mixed && !operation.responseBranches
        ? `    [${JSON.stringify(operation.contract.selector.operation)}]: (input: Parameters<typeof retained_${index}[${JSON.stringify(operation.contract.selector.operation)}]>[0], options: Options & {readonly capsule: Uint8Array}) => retained_${index}[${JSON.stringify(operation.contract.selector.operation)}](input, retainedOptions(options)),`
        : `    ...operation_${index}(${mixed ? `runtime[${JSON.stringify(operation.contract.selector.operation)}]` : 'runtime'}),`), '  });', '}', '');
  for (const [index, operation] of operations.entries()) {
    const dir = path.join(directory, 'operations', String(index));
    checkSemanticBudget(inspectDirectOperation(operation.contract).context.budget);
    if (signal?.aborted) throw new Error('Checked client generation cancelled');
    write(path.join(dir, 'client.ts'), generated[index]!.source);
    write(path.join(dir, 'contract.json'), generated[index]!.capsule);
    files[operation.contract.selector.operation] = `operations/${index}/contract.json`;
  }
  const {budget} = inspectDirectOperation(operations[0]!.contract).context;
  checkSemanticBudget(budget);
  write(path.join(directory, 'client.ts'), composeGeneratedSource(lines.join('\n'), resolvePreamble('direct-client')));
  return Object.freeze(files);
}
