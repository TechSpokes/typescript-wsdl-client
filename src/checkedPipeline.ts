/**
 * Opt-in checked client and pipeline orchestration over the existing native owners.
 * @since Unreleased
 * @see ../docs/decisions/003-content-model-contracts.md
 */
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {pathToFileURL} from 'node:url';
import {types} from 'node:util';
import {createHash} from 'node:crypto';
import {constants as bufferConstants} from 'node:buffer';
import {resolveResourceUri} from './loader/schemaResources.js';
import type {PipelineOptions} from './pipeline.js';
import {selectComponentOperations, selectComponentOperationInRequest, inspectDirectOperation, CLOSED_OPERATION_SCOPE} from './compiler/directOperation.js';
import {LAX_WILDCARD_OPERATION_SCOPE} from './compiler/scopedLaxWildcards.js';
import type {ComponentQualificationScope, DirectOperationSelector, SchemaQualificationDiagnostic} from './compiler/directOperation.js';
import {prepareComponentSourceForOperation} from './compiler/directSourceCapsule.js';
import {inspectComponentSourceService} from './compiler/directSourceCapsule.js';
import type {ReconstructedComponentSource} from './compiler/directSourceCapsule.js';
import {generateComponentClient, writeComponentServiceClient} from './client/generateDirectClient.js';
import type {GeneratedComponentClient} from './client/generateDirectClient.js';
import {copyOriginalSchemaResource, loadSemanticSchemaInput, prepareSchemaSnapshotFiles} from './loader/schemaInput.js';
import type {SchemaInput, SchemaInputOptions} from './loader/schemaInput.js';
import {prepareCorrectedSourceInputs, SourceCorrectionError} from './compiler/sourceCorrections.js';
import {createApplicationBudget} from './compiler/semanticBudget.js';
import {directLoadingLimits} from './compiler/directExecutionPolicy.js';
import {generateComponentServiceGateway} from './gateway/generateCheckedGateway.js';
import {assertGatewayTarget, type GatewayTarget} from './gateway/checkedWorker.js';
import {generateCheckedApp} from './app/generateCheckedApp.js';
import {generateCheckedTests} from './test/generateCheckedTests.js';
import {checkedArtifactLocation, checkedPathContains, verifyCheckedArtifact, writeCheckedArtifact, type CheckedArtifactWriter} from './generation/checkedArtifactFiles.js';
import {commonSourceDirectory, assertCanonicalSourceLayout} from './generation/sourceLayout.js';
import {createComponentRecordProjection, inspectComponentRecordProjection} from './compiler/componentRecordProjection.js';
import type {ComponentRecordProjectionSpec, ComponentRecordProjectionAssociation, ComponentRecordProjection} from './compiler/componentRecordProjection.js';
import {createComponentResponseBranches, inspectComponentResponseBranches, COMPONENT_RESPONSE_BRANCH_LIMITS} from './compiler/componentResponseBranches.js';
import type {ComponentResponseBranches} from './compiler/componentResponseBranches.js';
import {isXmlNCName} from './loader/orderedSyntax.js';
import {acquireStandardSchemaLibrary, SCHEMA_ELEMENT_LIBRARY} from './compiler/standardSchemaComponents.js';
import {ComponentSoapPreparation} from './compiler/componentSoapPreparation.js';
import {parseApplicationGroups} from './compiler/applicationGroups.js';
import type {ApplicationGroupsOptions, ApplicationGroupTarget, ApplicationGroupRecord} from './compiler/applicationGroups.js';
import {normalizeHttpResponseHeaders, normalizeHttpResponseHeaderNames} from './compiler/httpResponseHeaders.js';
import {inspectComponentValueMapping} from './compiler/directValues.js';
import {wsdlSourceDocumentation} from './generation/sourceDocumentation.js';
import type {CheckedWsdlDocumentation} from './generation/sourceDocumentation.js';
import {planComponentStream, type CheckedStreamSelection, type ComponentStreamPlan} from './compiler/componentStreamPlan.js';

function publicationChoices(data: Record<string, unknown>): Pick<CheckedComponentOptions, 'httpResponseHeaderNames' | 'httpResponseStatusHeaderName'> {
  const names = normalizeHttpResponseHeaderNames(normalizeHttpResponseHeaders(data.httpResponseHeaders), data.httpResponseHeaderNames, data.httpResponseStatusHeaderName);
  return {...(data.httpResponseHeaderNames === undefined ? {} : {httpResponseHeaderNames: Object.freeze(Object.fromEntries(
    Object.getOwnPropertyNames(data.httpResponseHeaderNames).sort().map(key => [key.toLowerCase(), names.headers[key.toLowerCase()]!]))) }),
    ...(data.httpResponseStatusHeaderName === undefined ? {} : {httpResponseStatusHeaderName: names.status})};
}

/** Explicit service operations and independently authorized snapshots for component generation. */
export interface CheckedComponentOptions {
  /** Explicit publication selection for generated routes; client observation alone never publishes. */
  readonly httpResponseHeaders?: readonly string[];
  readonly httpResponseHeaderNames?: Readonly<Record<string, string>>;
  readonly httpResponseStatusHeaderName?: string;
  readonly applicationGroups?: ApplicationGroupsOptions;
  readonly sourceCorrectionsFile?: string;
  readonly service: {readonly namespace: string; readonly local: string};
  readonly port: string;
  readonly fileRoots: readonly string[];
  readonly signal?: AbortSignal;
  readonly selectors: readonly DirectOperationSelector[];
  readonly sourceResources: readonly {readonly uri: string; readonly file: string; readonly canonicalUri?: string; readonly contentType?: string}[];
  readonly sourceUri?: string;
  readonly sourceOrigins: readonly string[];
  readonly namespaceLocations?: readonly {readonly namespace: string; readonly location: string}[];
  readonly basePath?: string;
  readonly standardLibraries?: readonly string[];
  readonly qualificationScope?: ComponentQualificationScope;
  readonly recordProjections?: readonly CheckedComponentRecordProjection[];
  readonly responseBranches?: readonly CheckedComponentResponseBranches[];
  readonly streams?: readonly CheckedStreamSelection[];
}

/** Explicit pinned full-output grammars for the bounded response-branch family.
 * @since 1.6.0
 * @constraints Each outer selector retains its existing success record projection.
 */
export interface CheckedComponentResponseBranches {
  readonly version: 'component-response-branches-v1';
  readonly selector: DirectOperationSelector;
  readonly branches: readonly Readonly<{id: string; source: string; selector: DirectOperationSelector;
    path: readonly {readonly namespace: string; readonly local: string}[];
    resources: readonly Readonly<{uri: string; digest: string}>[];
    standardLibraries?: readonly string[]}>[];
}
type CheckedComponentRecordProjection = Readonly<{selector: DirectOperationSelector; source: string;
  recordSelector: DirectOperationSelector; standardLibraries?: readonly string[]}> & (
    Readonly<{spec: ComponentRecordProjectionSpec; scope?: never; recordPath?: never}>
    | (ComponentRecordProjectionAssociation & Readonly<{spec?: never}>));

/**
 * Diagnostic coverage data; it confers no generation or execution authority.
 * @since Unreleased
 */
export interface CheckedInventory {
  readonly applicationGroups?: {readonly targets: readonly ApplicationGroupTarget[]; readonly records: readonly ApplicationGroupRecord[]};
  readonly wsdlDocumentation?: CheckedWsdlDocumentation;
  readonly model: string;
  readonly assurance: string;
  readonly admitted: false;
  readonly selection: {readonly selector: DirectOperationSelector; readonly selectors?: readonly DirectOperationSelector[]; readonly service: CheckedComponentOptions['service']; readonly port: string};
  readonly operations: readonly {readonly portType: {readonly namespace: string; readonly local: string}; readonly operation: string;
    readonly requested: boolean; readonly selected: boolean; readonly generated: boolean; readonly executed: boolean; readonly status: string}[];
}

/** Source and output choices for standalone checked client generation.
 * @since Unreleased
 */
export interface CheckedClientOptions {
  readonly wsdl: string;
  readonly clientOutDir: string;
  readonly checkedComponents?: Partial<CheckedComponentOptions>;
}

/** Diagnostic inventory and plan for a generated checked client.
 * @since Unreleased
 */
export interface CheckedClientResult {
  readonly checked: CheckedInventory;
  readonly planning: import('./checkedPlanning.js').CheckedComponentPlan;
}

export type CheckedComponentOutputs = {clientDir: string} | {
  clientDir?: string; gatewayDir?: string; openapiFile: string; basePath: string; target?: GatewayTarget;
};

/** Source, document path and route names for checked OpenAPI generation. */
export interface CheckedOpenAPIOptions extends Omit<CheckedClientOptions, 'clientOutDir'> {
  readonly openapiFile: string;
  readonly versionSlug: string;
  readonly serviceSlug: string;
}

/** Check the existing client and OpenAPI against the same source before writing the gateway. */
export interface CheckedGatewayOptions extends CheckedOpenAPIOptions {
  readonly target?: GatewayTarget;
  readonly clientOutDir: string;
  readonly gatewayDir: string;
}

/** Scaffold an app and optional tests around existing, matched checked artifacts. */
export interface CheckedAppOptions extends CheckedGatewayOptions {
  readonly appDir: string;
  readonly force?: boolean;
  readonly host?: string;
  readonly port?: number;
  readonly test?: {readonly testDir: string; readonly force?: boolean};
}

/** The qualified operation inventory, diagnostic plan, and emitted HTTP contract. */
export interface CheckedOpenAPIResult extends CheckedClientResult {
  readonly openapiDoc: Readonly<Record<string, unknown>>;
}

/** Read explicit component configuration without invoking getters or accepting unknown controls.
 * @returns A copied configuration; all schema, mapping and operation decisions remain native duties.
 * @throws TypeError For missing, malformed, duplicate or unsupported configuration.
 */
export function parseCheckedComponentOptions(value: unknown): CheckedComponentOptions {
  return parseComponentOptions(value, true) as CheckedComponentOptions;
}

/** Validate caller choices before discovery without fabricating resolved identities.
 * @param value Data-only optional choices.
 * @returns Copied choices; absent selections remain absent.
 * @throws TypeError For malformed or unsupported controls.
 */
export function parseCheckedComponentChoices(value: unknown): Partial<CheckedComponentOptions> {
  return parseComponentOptions(value, false);
}

function parseComponentOptions(value: unknown, resolved: boolean): Partial<CheckedComponentOptions> {
  const record = (input: unknown, allowed: readonly string[], required = allowed): Record<string, unknown> => {
    if (!input || typeof input !== 'object' || types.isProxy(input) || ![null, Object.prototype].includes(Object.getPrototypeOf(input) as object | null)) throw new TypeError('Data-only component configuration required');
    const result: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
    for (const key of Reflect.ownKeys(input)) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key)!;
      if (typeof key !== 'string' || !allowed.includes(key) || !('value' in descriptor)) throw new TypeError('Unknown component configuration or accessor');
      result[key] = descriptor.value;
    }
    if (required.some(key => !Object.hasOwn(result, key))) throw new TypeError('Missing component configuration');
    return result;
  };
  const array = (input: unknown): unknown[] => {
    if (!Array.isArray(input) || types.isProxy(input) || Reflect.ownKeys(input).length !== input.length + 1) throw new TypeError('Dense component configuration array required');
    const result: unknown[] = [];
    for (let index = 0; index < input.length; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(input, String(index));
      if (!descriptor || !('value' in descriptor)) throw new TypeError('Data-only component configuration array required');
      result.push(descriptor.value);
    }
    return result;
  };
  const text = (input: unknown): string => {if (typeof input !== 'string' || !input.length) throw new TypeError('Nonempty configuration string required'); return input;};
  const name = (input: unknown) => {const n = record(input, ['namespace', 'local']);
    if (typeof n.namespace !== 'string') throw new TypeError('Namespace string required'); return {namespace: n.namespace, local: text(n.local)};};
  const selector = (input: unknown) => {const s = record(input, ['portType', 'binding', 'operation']);
    return {portType: name(s.portType), binding: name(s.binding), operation: text(s.operation)};};
  const libraries = (input: unknown) => {
    const ids = array(input).map(text);
    if (ids.some(id => id !== SCHEMA_ELEMENT_LIBRARY) || new Set(ids).size !== ids.length) throw new TypeError('Known unique standard libraries required');
    return ids.sort();
  };
  const data = record(value, ['selectors', 'service', 'port', 'fileRoots', 'sourceResources', 'sourceOrigins', 'sourceUri', 'namespaceLocations', 'basePath', 'signal', 'standardLibraries', 'qualificationScope', 'recordProjections', 'responseBranches', 'applicationGroups', 'sourceCorrectionsFile', 'httpResponseHeaders', 'httpResponseHeaderNames', 'httpResponseStatusHeaderName', 'streams'],
    resolved ? ['selectors', 'service', 'port', 'fileRoots', 'sourceResources', 'sourceOrigins'] : []);
  if (['selectors', 'service', 'port', 'fileRoots', 'sourceResources', 'sourceOrigins'].some(key => Object.hasOwn(data, key) && data[key] === undefined))
    throw new TypeError('Explicit component choices must not be undefined');
  const selectors = data.selectors === undefined ? undefined : array(data.selectors).map(selector);
  if (selectors && (!selectors.length || new Set(selectors.map(selector => JSON.stringify(selector))).size !== selectors.length)) throw new TypeError('Nonempty unique component selectors required');
  const streams = data.streams === undefined ? undefined : array(data.streams).map((input): CheckedStreamSelection => {
    const entry = record(input, ['selector', 'path', 'format', 'completionMarker', 'recordType'], ['selector', 'path', 'format']);
    if (entry.format !== 'ndjson' && entry.format !== 'json-array') throw new TypeError('Checked stream format must be ndjson or json-array');
    if (entry.completionMarker !== undefined && typeof entry.completionMarker !== 'boolean') throw new TypeError('Checked stream completionMarker must be boolean');
    const path = array(entry.path).map(step => typeof step === 'string' ? text(step) : name(step));
    if (path.length < 2 || path.length > 32 || path.some(step => !isXmlNCName(typeof step === 'string' ? step : step.local)))
      throw new TypeError('Checked stream path requires a wrapper and record declaration');
    return {selector: selector(entry.selector), path, format: entry.format,
      ...(entry.completionMarker === true ? {completionMarker: true} : {}),
      ...(entry.recordType === undefined ? {} : {recordType: name(entry.recordType)})};
  });
  if (streams) {
    const keys = streams.map(stream => JSON.stringify(stream.selector));
    if (new Set(keys).size !== keys.length || selectors && keys.some(key => !selectors.some(selector => JSON.stringify(selector) === key)))
      throw new TypeError('Streams require unique requested operation selectors');
    if (streams.length && data.httpResponseHeaders !== undefined) throw new TypeError('Checked streaming does not support upstream HTTP header publication');
  }
  const fileRoots = data.fileRoots === undefined ? undefined : array(data.fileRoots).map(text);
  const sourceResources = data.sourceResources === undefined ? undefined : array(data.sourceResources).map(input => {const r = record(input, ['uri', 'file', 'canonicalUri', 'contentType'], ['uri', 'file']);
    return {uri: text(r.uri), file: text(r.file), ...(r.canonicalUri === undefined ? {} : {canonicalUri: resolveResourceUri(text(r.canonicalUri))}),
      ...(r.contentType === undefined ? {} : {contentType: text(r.contentType)})};});
  const sourceOrigins = data.sourceOrigins === undefined ? undefined : array(data.sourceOrigins).map(text);
  const standardLibraries = data.standardLibraries === undefined ? undefined : libraries(data.standardLibraries);
  const qualificationScope = data.qualificationScope;
  if (qualificationScope !== undefined && qualificationScope !== CLOSED_OPERATION_SCOPE && qualificationScope !== LAX_WILDCARD_OPERATION_SCOPE)
    throw new TypeError('Unsupported checked qualificationScope');
  if (qualificationScope && (data.sourceCorrectionsFile !== undefined || data.recordProjections !== undefined || data.responseBranches !== undefined))
    throw new TypeError('Closed operation qualification requires original sources and no companion contracts');
  const recordProjections = data.recordProjections === undefined ? undefined : array(data.recordProjections).map<CheckedComponentRecordProjection>(input => {
    const r = record(input, ['selector', 'source', 'recordSelector', 'spec', 'scope', 'recordPath', 'standardLibraries'], ['selector', 'source', 'recordSelector']);
    const common = {selector: selector(r.selector), source: text(r.source), recordSelector: selector(r.recordSelector),
      ...(r.standardLibraries === undefined ? {} : {standardLibraries: libraries(r.standardLibraries)})};
    const path = (input: unknown) => {const names = array(input).map(name); if (!names.length) throw new TypeError('Nonempty record path required'); return names;};
    if (!Object.hasOwn(r, 'spec')) {
      if (r.scope !== 'records-with-declared-wrapper-scope') throw new TypeError('Explicit records-with-declared-wrapper-scope acknowledgement required');
      return {...common, scope: r.scope, ...(r.recordPath === undefined ? {} : {recordPath: path(r.recordPath)})};
    }
    if (Object.hasOwn(r, 'scope') || Object.hasOwn(r, 'recordPath')) throw new TypeError('Conflicting concise and complete record projection choices');
    const s = record(r.spec, ['version', 'scope', 'payloadPath', 'recordPath', 'opaqueExclusions']);
    if (s.version !== 'component-record-scope-v1' || s.scope !== 'records-with-declared-wrapper-scope') throw new TypeError('Supported explicit record projection required');
    const opaqueExclusions = array(s.opaqueExclusions).map<ComponentRecordProjectionSpec['opaqueExclusions'][number]>(input => {
      const e = record(input, ['path', 'reason']);
      if (e.reason !== 'standard-schema-metadata' && e.reason !== 'wrapper-declaration-universe') throw new TypeError('Explicit supported exclusion reason required');
      return {path: path(e.path), reason: e.reason};
    });
    const spec: ComponentRecordProjectionSpec = {version: 'component-record-scope-v1', scope: 'records-with-declared-wrapper-scope',
      payloadPath: path(s.payloadPath), recordPath: path(s.recordPath), opaqueExclusions};
    return {...common, spec};
  });
  if (recordProjections) {
    const keys = recordProjections.map(item => JSON.stringify(item.selector));
    if (new Set(keys).size !== keys.length || selectors && keys.some(key => !selectors.some(selector => JSON.stringify(selector) === key)))
      throw new TypeError('Record projections require unique requested outer selectors');
  }
  const responseBranches = data.responseBranches === undefined ? undefined : array(data.responseBranches).map<CheckedComponentResponseBranches>(input => {
    const entry = record(input, ['version', 'selector', 'branches']);
    if (entry.version !== 'component-response-branches-v1') throw new TypeError('Supported response branch configuration version required');
    const branches = array(entry.branches);
    if (!branches.length || branches.length > COMPONENT_RESPONSE_BRANCH_LIMITS.maxBranches) throw new TypeError('One to eight response branches required');
    const ids = new Set<string>();
    return {version: entry.version, selector: selector(entry.selector), branches: branches.map(raw => {
      const branch = record(raw, ['id', 'source', 'selector', 'path', 'resources', 'standardLibraries'], ['id', 'source', 'selector', 'path', 'resources']);
      const id = text(branch.id);
      if (!isXmlNCName(id) || id.length > COMPONENT_RESPONSE_BRANCH_LIMITS.maxIdLength || id === 'success' || ids.has(id)) throw new TypeError('Unique bounded application-error branch identifiers required');
      ids.add(id);
      const path = array(branch.path).map(name);
      if (!path.length || path.length > COMPONENT_RESPONSE_BRANCH_LIMITS.maxPath || path.some(step => !isXmlNCName(step.local))) throw new TypeError('Bounded exact response branch path required');
      const resources = array(branch.resources).map(pin => {
        const resource = record(pin, ['uri', 'digest']), digest = text(resource.digest);
        if (!/^[a-f0-9]{64}$/.test(digest)) throw new TypeError('Original response branch SHA256 pin required');
        return {uri: resolveResourceUri(text(resource.uri)), digest};
      });
      if (!resources.length || resources.length > 256 || new Set(resources.map(pin => pin.uri)).size !== resources.length) throw new TypeError('Bounded unique complete response branch resource pins required');
      return {id, source: text(branch.source), selector: selector(branch.selector), path, resources,
        ...(branch.standardLibraries === undefined ? {} : {standardLibraries: libraries(branch.standardLibraries)})};
    })};
  });
  if (responseBranches) {
    const keys = responseBranches.map(entry => JSON.stringify(entry.selector));
    if (new Set(keys).size !== keys.length || keys.some(key => !recordProjections?.some(entry => JSON.stringify(entry.selector) === key)))
      throw new TypeError('Response branches require unique existing success record projections');
  }
  const namespaceLocations = data.namespaceLocations === undefined ? undefined : array(data.namespaceLocations).map(input => {
    const r = record(input, ['namespace', 'location']); if (typeof r.namespace !== 'string') throw new TypeError('Namespace string required');
    return {namespace: r.namespace, location: text(r.location)};
  });
  const basePath = data.basePath === undefined ? undefined : text(data.basePath);
  if (basePath && (!basePath.startsWith('/') || basePath.endsWith('/') || basePath.split('/').slice(1).some(segment => !/^(?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+$/.test(segment)))) throw new TypeError('Literal nonempty route prefix required');
  if (data.signal !== undefined && !(data.signal instanceof AbortSignal)) throw new TypeError('Native AbortSignal required');
  return {...(selectors ? {selectors} : {}), ...(data.service === undefined ? {} : {service: name(data.service)}),
    ...(data.httpResponseHeaders === undefined ? {} : {httpResponseHeaders: normalizeHttpResponseHeaders(data.httpResponseHeaders)}),
    ...publicationChoices(data),
    ...(data.sourceCorrectionsFile === undefined ? {} : {sourceCorrectionsFile: text(data.sourceCorrectionsFile)}),
    ...(Object.hasOwn(data, 'applicationGroups') ? {applicationGroups: parseApplicationGroups(data.applicationGroups)} : {}),
    ...(data.port === undefined ? {} : {port: text(data.port)}), ...(fileRoots ? {fileRoots} : {}),
    ...(sourceResources ? {sourceResources} : {}), ...(sourceOrigins ? {sourceOrigins} : {}),
    ...(data.sourceUri === undefined ? {} : {sourceUri: resolveResourceUri(text(data.sourceUri))}),
    ...(standardLibraries ? {standardLibraries} : {}), ...(qualificationScope ? {qualificationScope} : {}),
    ...(recordProjections ? {recordProjections} : {}), ...(responseBranches ? {responseBranches} : {}), ...(streams ? {streams} : {}),
    ...(namespaceLocations ? {namespaceLocations} : {}), ...(basePath ? {basePath} : {}), ...(data.signal ? {signal: data.signal as AbortSignal} : {})};
}

export interface PreparedCheckedSourceInputs {
  readonly main: SchemaInput;
  readonly companions: ReadonlyMap<string, SchemaInput>;
  readonly correctionPreparation: ReturnType<typeof prepareCorrectedSourceInputs>;
  readonly provenance: Awaited<ReturnType<typeof prepareCorrectedSourceInputs>>['provenance'] & {
    readonly recipeFile: {readonly digest: string};
  };
}

/**
 * Acquire the complete authorized original source closure for correction and diagnostic inventory.
 * @param source Main source location, retaining its configured logical URI.
 * @param config Explicit loading scope and companion sources.
 * @param acquiredMain Already acquired main closure, reused without another source read.
 * @returns Original main and companion inputs with their shared loading policy and work accounting.
 * @throws For unavailable or unauthorized sources and exhausted source limits.
 * @constraints Acquisition does not qualify sources or grant response authority.
 */
export async function acquireCheckedSourceInputs(source: string, config: Pick<CheckedComponentOptions,
  'fileRoots' | 'sourceOrigins' | 'sourceResources'> & Partial<CheckedComponentOptions>, acquiredMain?: SchemaInput) {
  const tick = () => config.signal?.throwIfAborted();
  const budget = createApplicationBudget();
  tick();
  const loading: SchemaInputOptions = {policy: {fileRoots: config.fileRoots, allowedOrigins: config.sourceOrigins},
    namespaceLocations: new Map(config.namespaceLocations?.map(item => [item.namespace, item.location])), signal: config.signal,
    limits: acquiredMain?.limits, chargeWork: amount => {tick(); budget.chargeWork(amount);}};
  const acquire = async (reference: string, main: boolean): Promise<SchemaInput> => {
    tick();
    const prepared = await prepareSchemaSnapshotFiles(reference, config.sourceResources, {...loading,
      ...(main && config.sourceUri ? {sourceUri: config.sourceUri} : {})});
    return loadSemanticSchemaInput(main && config.sourceUri ? config.sourceUri : prepared.source, prepared.loading);
  };
  const main = acquiredMain ?? await acquire(source, true);
  loading.limits = main.limits;
  const companions = new Map<string, SchemaInput>();
  for (const projection of config.recordProjections ?? []) {
    tick();
    const key = resolveResourceUri(projection.source);
    if (!companions.has(key)) companions.set(key, key === main.root.uri ? main : await acquire(projection.source, false));
  }
  for (const entry of config.responseBranches ?? []) for (const branch of entry.branches) {
    tick(); const key = resolveResourceUri(branch.source);
    if (!companions.has(key)) companions.set(key, key === main.root.uri ? main : await acquire(branch.source, false));
    assertResponseBranchPins(companions.get(key)!, branch.resources);
  }
  return {main, companions, loading};
}

/** Authenticate every original grammar byte before applying any explicit source correction.
 * @param source Independently acquired original error closure.
 * @param pins Complete original URI/digest inventory, never refreshed from observed responses.
 * @returns Nothing when the exact closed original inventory agrees.
 * @throws TypeError For a stale, incomplete, extra or ambiguous resource pin.
 */
function assertResponseBranchPins(source: SchemaInput, pins: CheckedComponentResponseBranches['branches'][number]['resources']): void {
  const expected = new Map(pins.map(pin => [pin.uri, pin.digest]));
  if (expected.size !== source.resources.length || source.resources.some(resource => expected.get(resource.uri) !== resource.digest))
    throw new TypeError('responseBranches: stale or incomplete original source closure pins');
}

/** Correct and reload the complete authorized project closure without mutating original sources. */
export async function prepareCheckedSourceInputs(source: string, config: Pick<CheckedComponentOptions,
  'fileRoots' | 'sourceOrigins' | 'sourceResources'> & Partial<CheckedComponentOptions>, acquiredMain?: SchemaInput,
  originals?: Awaited<ReturnType<typeof acquireCheckedSourceInputs>>): Promise<PreparedCheckedSourceInputs> {
  if (!config.sourceCorrectionsFile) throw new TypeError('Source correction preparation requires sourceCorrectionsFile');
  const {main, companions, loading} = originals ?? await acquireCheckedSourceInputs(source, config, acquiredMain);
  const tick = () => config.signal?.throwIfAborted();
  const recipeFile = path.resolve(config.sourceCorrectionsFile);
  tick();
  const handle = await fs.promises.open(recipeFile, 'r');
  let bytes: Buffer;
  try {
    const stat = await handle.stat();
    const maximum = Math.min(main.limits.resourceBytes, bufferConstants.MAX_LENGTH - 1);
    if (!stat.isFile() || !Number.isSafeInteger(stat.size) || stat.size > maximum) throw new RangeError('Source correction recipe exceeds the source resource byte capacity');
    // @constraints One extra byte detects growth without permitting an unbounded read after the size check.
    const buffer = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < buffer.length) {
      tick();
      const result = await handle.read(buffer, offset, buffer.length - offset, null);
      if (!result.bytesRead) break;
      offset += result.bytesRead;
    }
    tick();
    if (offset !== stat.size) throw new TypeError('Source correction recipe changed during acquisition');
    bytes = buffer.subarray(0, offset);
    loading.chargeWork?.(512 + bytes.byteLength * 8);
  } finally {await handle.close();}
  tick();
  let recipe: unknown;
  try {recipe = JSON.parse(bytes.toString('utf8')) as unknown;}
  catch {throw new SourceCorrectionError('invalid-recipe', 'Source correction file must contain valid JSON');}
  const corrected = prepareCorrectedSourceInputs([main, ...companions.values()], recipe, config.signal);
  const effective = new Map<string, SchemaInput>();
  const reload = async (input: SchemaInput): Promise<SchemaInput> => {
    const previous = effective.get(input.root.uri);
    if (previous) return previous;
    const result = await loadSemanticSchemaInput(input.root.uri, {...loading, offlineResources: corrected.resources});
    effective.set(input.root.uri, result);
    return result;
  };
  const effectiveMain = await reload(main);
  const effectiveCompanions = new Map<string, SchemaInput>();
  for (const [key, input] of companions) effectiveCompanions.set(key, await reload(input));
  return {main: effectiveMain, companions: effectiveCompanions, correctionPreparation: corrected, provenance: {...corrected.provenance,
    recipeFile: {digest: createHash('sha256').update(bytes).digest('hex')}}};
}

/** Generate a checked client and its portable source snapshots from original metadata.
 * @param opts WSDL path or URL, explicit client directory and optional component choices.
 * @returns Diagnostic planning and generation inventory.
 * @throws CheckedPlanningError If source qualification or client preparation refuses.
 * @throws Error For missing output or filesystem failures.
 * @sideEffects Reads authorized metadata and writes client artifacts without dispatching SOAP.
 * @since Unreleased
 */
export async function generateCheckedClient(opts: CheckedClientOptions): Promise<CheckedClientResult> {
  if (!opts.clientOutDir) throw new Error('Checked client generation requires an explicit client output directory');
  const clientDir = path.resolve(opts.clientOutDir);
  const {config, native, report} = await prepareCheckedGeneration(opts.wsdl, opts.checkedComponents, {clientDir});
  const {inventory} = await emitComponentClient(config, clientDir, native, report);
  return {checked: inventory, planning: report};
}

async function prepareCheckedGeneration(wsdl: string, choices: Partial<CheckedComponentOptions> | undefined,
  outputs: CheckedComponentOutputs) {
  const {prepareCheckedComponentPlan, CheckedPlanningError} = await import('./checkedPlanning.js');
  const {config, native, report} = await prepareCheckedComponentPlan(wsdl, choices, outputs);
  if (!native || !config) throw new CheckedPlanningError(report);
  return {config, native, report};
}

function checkedBasePath(versionSlug: string, serviceSlug: string): string {
  if (![versionSlug, serviceSlug].every(slug => typeof slug === 'string' && /^[A-Za-z0-9_-]+$/.test(slug))) {
    throw new Error('Checked route slugs must use letters, digits, underscores or hyphens');
  }
  return `/${versionSlug}/${serviceSlug}`;
}

export function checkedAppReservedNames(target?: GatewayTarget): string[] {
  return ['package.json', 'tsconfig.json', 'README.md', '.gitignore', 'dist', 'node_modules', '.git',
    ...(target === 'cloudflare-workers'
      ? ['worker.ts', 'worker-settings.json', 'build-worker-config.ts', '.checked-wrangler.json', 'worker-configuration.d.ts', '.wrangler']
      : ['server.ts', 'checked-gateway.example.json', 'checked-gateway.local.json'])];
}

function assertCheckedLocations(outputs: readonly string[], appDir?: string, target?: GatewayTarget): void {
  if (appDir) {
    if (outputs.some(file => {const relative = path.relative(appDir, file); return !relative || relative === '..'
      || relative.startsWith('..' + path.sep) || path.isAbsolute(relative);})) {
      throw new Error('Checked project client, gateway, OpenAPI and tests must be within appDir');
    }
    const otherScaffold = target === 'cloudflare-workers' ? ['server.ts', 'checked-gateway.example.json'] : ['worker.ts', 'worker-settings.json'];
    if (otherScaffold.every(name => fs.existsSync(path.join(appDir, name)))) {
      throw new Error('This app directory contains the other checked gateway target. Choose separate output directories for each host');
    }
    const reserved = new Set(checkedAppReservedNames(target).map(name => name.toLowerCase()));
    if (outputs.some(file => reserved.has(path.relative(appDir, file).split(path.sep)[0]!.toLowerCase()))) {
      throw new Error('Checked artifact outputs must not occupy scaffold files or build/dependency directories');
    }
  }
  for (const [index, output] of outputs.entries()) {
    if (outputs.slice(index + 1).some(other => checkedPathContains(output, other) || checkedPathContains(other, output))) {
      throw new Error('Checked artifact output locations must not overlap');
    }
  }
}

async function prepareCheckedHttpStages(opts: CheckedOpenAPIOptions,
  paths: {clientDir?: string; gatewayDir?: string; openapiFile: string; target?: GatewayTarget}) {
  const prepared = await prepareCheckedGeneration(opts.wsdl, opts.checkedComponents,
    {...paths, basePath: checkedBasePath(opts.versionSlug, opts.serviceSlug)});
  if (!prepared.native.gateway) throw new TypeError('Prepared gateway required');
  return {...prepared, gateway: prepared.native.gateway};
}

/** Write the checked OpenAPI document for the original WSDL and selected operations.
 * @throws If native qualification or document generation refuses.
 * @since 1.12.0
 */
export async function generateCheckedOpenAPI(opts: CheckedOpenAPIOptions): Promise<CheckedOpenAPIResult> {
  if (!opts.openapiFile) throw new Error('Checked OpenAPI generation requires an explicit OpenAPI file');
  const openapiFile = path.resolve(opts.openapiFile);
  const {config, native, report, gateway} = await prepareCheckedHttpStages(opts, {openapiFile});
  const file = checkedArtifactLocation(openapiFile);
  const sourceFiles = [resolveResourceUri(opts.wsdl), ...(native.layout?.allResources.map(resource => resource.uri) ?? [])]
    .filter(uri => new URL(uri).protocol === 'file:').map(uri => fileURLToPath(uri));
  sourceFiles.push(...config.sourceResources.map(resource => resource.file));
  if (config.sourceCorrectionsFile) sourceFiles.push(config.sourceCorrectionsFile);
  if (sourceFiles.some(source => path.relative(file, checkedArtifactLocation(source)) === '')) {
    throw new Error('The checked OpenAPI output overlaps an original source file. Choose a separate --openapi-file');
  }
  gateway.emitOpenAPI();
  return {checked: componentInventory(config, native, report), planning: report, openapiDoc: gateway.doc};
}

function checkedGatewayPaths(opts: CheckedGatewayOptions) {
  if (!opts.clientOutDir || !opts.gatewayDir || !opts.openapiFile) {
    throw new Error('Checked gateway generation requires explicit client, OpenAPI and gateway paths');
  }
  return {clientDir: path.resolve(opts.clientOutDir), gatewayDir: path.resolve(opts.gatewayDir), openapiFile: path.resolve(opts.openapiFile)};
}

/** Write gateway files after verifying the existing client and OpenAPI against the original WSDL.
 * @throws If source qualification fails or a required checked artifact is missing or mismatched.
 * @since 1.12.0
 */
export async function generateCheckedGateway(opts: CheckedGatewayOptions): Promise<CheckedOpenAPIResult> {
  assertGatewayTarget(opts.target);
  const paths = checkedGatewayPaths(opts);
  assertCheckedLocations(Object.values(paths));
  const {config, native, report, gateway} = await prepareCheckedHttpStages(opts, {...paths, target: opts.target});
  gateway.emitOpenAPI(verifyCheckedArtifact);
  const {inventory} = await emitComponentClient(config, paths.clientDir, native, report, verifyCheckedArtifact);
  gateway.emitGateway();
  return {checked: inventory, planning: report, openapiDoc: gateway.doc};
}

/** Write consumer-owned app and test scaffolds around verified checked artifacts.
 * @throws If paths overlap, source qualification fails, or a required artifact is missing or mismatched.
 * @sideEffects Preserves existing scaffold files unless their respective force option is true.
 * @since 1.12.0
 */
export async function scaffoldCheckedApp(opts: CheckedAppOptions): Promise<CheckedOpenAPIResult> {
  if (!opts.appDir || opts.test && !opts.test.testDir) throw new Error('Checked scaffolding requires explicit app and test outputs');
  assertGatewayTarget(opts.target, opts);
  const paths = checkedGatewayPaths(opts), appDir = path.resolve(opts.appDir);
  const testDir = opts.test && path.resolve(opts.test.testDir);
  assertCheckedLocations([...Object.values(paths), ...(testDir ? [testDir] : [])], appDir, opts.target);
  const {config, native, report, gateway} = await prepareCheckedHttpStages(opts, {...paths, target: opts.target});
  gateway.emit(verifyCheckedArtifact);
  const {inventory, component} = await emitComponentClient(config, paths.clientDir, native, report, verifyCheckedArtifact);
  await generateCheckedApp({...paths, appDir, component, target: opts.target, streaming: native.streams.size > 0,
    force: opts.force, host: opts.host, port: opts.port});
  if (testDir) {
    const routePaths = Object.values(gateway.routes);
    await generateCheckedTests({clientDir: paths.clientDir, gatewayDir: paths.gatewayDir, appDir, testDir, force: opts.test?.force,
      routePath: routePaths[0]!, routePaths, sourceFile: component.source});
  }
  return {checked: inventory, planning: report, openapiDoc: gateway.doc};
}

/**
 * Generate the bounded preview without creating a flattened catalog authority.
 * @param opts Public pipeline options with the checked model explicitly selected.
 * @returns Documentation and an operation inventory; no native authority is serialized as a report.
 * @throws Error Before emission for unsupported controls or failed native qualification.
 * @sideEffects Writes generator-owned artifacts and preserves existing scaffolds unless forced.
 */
export async function runCheckedPipeline(opts: PipelineOptions) {
  const model = 'checked-components-v1';
  if (opts.catalogOut !== undefined && opts.catalogOut !== '') throw new Error(`${model} does not accept legacy catalog output`);
  if (opts.test && !opts.app) throw new Error('Checked scaffold tests require app generation');
  if (!opts.clientOutDir || !opts.gateway?.outDir || !opts.openapi?.outFile) {
    throw new Error(`${model} requires explicit client, OpenAPI and gateway outputs`);
  }
  if (opts.streamConfig || opts.streamConfigFile || opts.compiler && Object.keys(opts.compiler).length) {
    throw new Error(`${model} does not accept legacy compiler or streaming controls`);
  }
  const rejectExtra = (v: object | undefined, allowed: readonly string[]) => {
    if (v && Object.entries(v).some(([k, val]) => val !== undefined && !allowed.includes(k))) {
      throw new Error('Unsupported checked pipeline stage control; use the documented checked options');
    }
  };
  rejectExtra(opts.openapi, ['outFile']);
  assertGatewayTarget(opts.gateway.target, {test: opts.test});
  rejectExtra(opts.gateway, ['outDir', 'versionSlug', 'serviceSlug', 'target']);
  rejectExtra(opts.app, ['appDir', 'force', 'host', 'port']);
  rejectExtra(opts.test, ['testDir', 'force']);
  const {versionSlug, serviceSlug} = opts.gateway;
  const basePath = checkedBasePath(versionSlug, serviceSlug);
  const clientDir = path.resolve(opts.clientOutDir), gatewayDir = path.resolve(opts.gateway.outDir);
  const openapiFile = path.resolve(opts.openapi.outFile);
  const outputs = [clientDir, gatewayDir, openapiFile, ...(opts.test ? [path.resolve(opts.test.testDir)] : [])];
  assertCheckedLocations(outputs, opts.app && path.resolve(opts.app.appDir), opts.gateway.target);
  const {config, native, report} = await prepareCheckedGeneration(opts.wsdl, opts.checkedComponents,
    {clientDir, gatewayDir, openapiFile, basePath, target: opts.gateway.target});
  if (!native.gateway) throw new TypeError('Prepared gateway required');
  const {inventory, component} = await emitComponentClient(config, clientDir, native, report);
  const {doc, routes} = native.gateway;
  native.gateway.emit();
  if (opts.app) await generateCheckedApp({clientDir, gatewayDir, openapiFile, ...opts.app, component, target: opts.gateway.target,
    streaming: native.streams.size > 0});
  if (opts.test && opts.app) await generateCheckedTests({clientDir, gatewayDir, appDir: opts.app.appDir, routePath: Object.values(routes)[0]!,
    ...opts.test, routePaths: Object.values(routes), sourceFile: component.source});
  return {compiled: undefined, openapiDoc: doc, checked: inventory, planning: report};
}

/** Prepare through native owners only; internal handles remain within this invocation. */
export async function prepareComponentStages(wsdl: string, config: CheckedComponentOptions, acquired?: SchemaInput,
  outputs: CheckedComponentOutputs = {clientDir: 'client', gatewayDir: 'gateway', openapiFile: 'openapi.json', basePath: '/v1/service'},
  sourcePreparation?: PreparedCheckedSourceInputs, originals?: Awaited<ReturnType<typeof acquireCheckedSourceInputs>>) {
  const branchInputs = originals ?? (!sourcePreparation && config.responseBranches?.length ? await acquireCheckedSourceInputs(wsdl, config, acquired) : undefined);
  const correctedSources = sourcePreparation ?? (config.sourceCorrectionsFile ? await prepareCheckedSourceInputs(wsdl, config, acquired, branchInputs) : undefined);
  acquired = correctedSources?.main ?? branchInputs?.main ?? acquired;
  const tick = () => {if (config.signal?.aborted) throw new Error('Checked component generation cancelled');};
  const namespaces = new Map(config.namespaceLocations?.map(location => [location.namespace, location.location]));
  if (namespaces.size !== (config.namespaceLocations?.length ?? 0)) throw new TypeError('Duplicate namespace location');
  const budget = createApplicationBudget();
  const loading = {policy: {
    fileRoots: config.fileRoots, allowedOrigins: config.sourceOrigins}, namespaceLocations: namespaces,
    limits: directLoadingLimits(budget), signal: config.signal, chargeWork: (amount: number) => {tick(); budget.chargeWork(amount);}};
  const offlineResources = acquired ? new Map([...acquired.resourceAliases].map(([alias, uri]) => {
    const resource = acquired.resources.find(r => r.uri === uri)!;
    return [alias, {bytes: copyOriginalSchemaResource(acquired, uri, loading.chargeWork), digest: resource.digest, canonicalUri: uri,
      ...(resource.contentType === undefined ? {} : {contentType: resource.contentType})}] as const;
  })) : undefined;
  const prepared = acquired ? {source: resolveResourceUri(wsdl), loading: {...loading, offlineResources}}
    : await prepareSchemaSnapshotFiles(wsdl, config.sourceResources, {...loading, sourceUri: config.sourceUri});
  const selected = await selectComponentOperations(config.sourceUri ?? prepared.source, config.selectors, {loading: prepared.loading, signal: config.signal,
    standardLibraries: config.standardLibraries?.map(acquireStandardSchemaLibrary), qualificationScope: config.qualificationScope});
  const wholeSourceLegality = selected.map(result => result.kind === 'selected'
    ? result.contract.qualification?.wholeSourceLegality : result.wholeSourceLegality).find(value => value !== undefined);
  const refusals: {selector: DirectOperationSelector; kind: string; rule: string; schemaDiagnostic?: SchemaQualificationDiagnostic;
    dimension: 'qualification-and-correspondence' | 'mapping-and-artifact'}[] = selected.flatMap((result, index) =>
    result.kind === 'selected' ? [] : [{selector: config.selectors[index]!, kind: result.kind, rule: result.rule,
      ...(result.schemaDiagnostic ? {schemaDiagnostic: result.schemaDiagnostic} : {}), dimension: 'qualification-and-correspondence' as const}]);
  const expected: ReconstructedComponentSource[] = [];
  const projections = new Map<string, ComponentRecordProjection>();
  const responseBranches = new Map<string, ComponentResponseBranches>();
  const streams = new Map<ReconstructedComponentSource, ComponentStreamPlan>();
  const groups = new Map<string, NonNullable<CheckedComponentOptions['recordProjections']>[number][]>();
  for (const projection of config.recordProjections ?? []) {
    const key = JSON.stringify([resolveResourceUri(projection.source), projection.standardLibraries ?? []]);
    const group = groups.get(key) ?? []; group.push(projection); groups.set(key, group);
  }
  for (const group of groups.values()) {
    tick(); const first = group[0]!;
    const companionInput = (correctedSources?.companions ?? branchInputs?.companions)?.get(resolveResourceUri(first.source));
    const companionOffline = companionInput ? new Map([...companionInput.resourceAliases].map(([alias, uri]) => {
      const resource = companionInput.resources.find(item => item.uri === uri)!;
      return [alias, {bytes: copyOriginalSchemaResource(companionInput, uri, loading.chargeWork), digest: resource.digest, canonicalUri: uri,
        ...(resource.contentType === undefined ? {} : {contentType: resource.contentType})}] as const;
    })) : undefined;
    const source = companionInput ? {source: companionInput.root.uri, loading: {...loading, offlineResources: companionOffline}}
      : await prepareSchemaSnapshotFiles(first.source, config.sourceResources, {policy: {
      fileRoots: config.fileRoots, allowedOrigins: config.sourceOrigins}, namespaceLocations: namespaces,
      limits: directLoadingLimits(budget), signal: config.signal, chargeWork: amount => {tick(); budget.chargeWork(amount);}});
    const companions = await selectComponentOperations(source.source, group.map(item => item.recordSelector), {loading: source.loading,
      signal: config.signal, standardLibraries: first.standardLibraries?.map(acquireStandardSchemaLibrary)});
    for (const [index, entry] of group.entries()) {
      tick(); let companion = companions[index]!;
      const outer = selected[config.selectors.findIndex(selector => JSON.stringify(selector) === JSON.stringify(entry.selector))]!;
      if (outer.kind !== 'selected') continue;
      if (config.responseBranches?.some(branches => JSON.stringify(branches.selector) === JSON.stringify(entry.selector))) {
        companion = await selectComponentOperationInRequest(source.source, entry.recordSelector, {loading: source.loading,
          signal: config.signal, standardLibraries: first.standardLibraries?.map(acquireStandardSchemaLibrary)}, inspectDirectOperation(outer.contract).context.budget);
      }
      if (companion.kind !== 'selected') {refusals.push({selector: entry.selector, kind: companion.kind, rule: `record-source:${companion.rule}`, dimension: 'mapping-and-artifact'}); continue;}
      const native = createComponentRecordProjection(outer.contract, companion.contract, entry.spec ?? {
        scope: entry.scope, ...(entry.recordPath ? {recordPath: entry.recordPath} : {})}, {signal: config.signal});
      if (native.kind !== 'component-record-projection') {refusals.push({selector: entry.selector, kind: native.kind, rule: native.rule, dimension: 'mapping-and-artifact'}); continue;}
      projections.set(JSON.stringify(entry.selector), native);
    }
  }
  for (const entry of config.responseBranches ?? []) {
    tick(); const key = JSON.stringify(entry.selector), projection = projections.get(key);
    const outer = selected[config.selectors.findIndex(selector => JSON.stringify(selector) === key)];
    if (!projection || outer?.kind !== 'selected') continue;
    const {budget: branchBudget} = inspectDirectOperation(outer.contract).context;
    const errors = [];
    for (const branch of entry.branches) {
      tick(); const input = (correctedSources?.companions ?? branchInputs?.companions)?.get(resolveResourceUri(branch.source));
      if (!input) throw new TypeError('responseBranches: original pinned source was not acquired');
      const offline = new Map([...input.resourceAliases].map(([alias, uri]) => {
        const resource = input.resources.find(item => item.uri === uri)!;
        return [alias, {bytes: copyOriginalSchemaResource(input, uri, amount => {tick(); branchBudget.chargeWork(amount);}),
          digest: resource.digest, canonicalUri: uri, ...(resource.contentType === undefined ? {} : {contentType: resource.contentType})}] as const;
      }));
      const error = await selectComponentOperationInRequest(input.root.uri, branch.selector,
        {loading: {...loading, offlineResources: offline}, signal: config.signal,
          standardLibraries: branch.standardLibraries?.map(acquireStandardSchemaLibrary)}, branchBudget);
      if (error.kind !== 'selected') {
        refusals.push({selector: entry.selector, kind: error.kind, rule: `response-branch-source:${error.rule}`, dimension: 'mapping-and-artifact'});
        continue;
      }
      errors.push({id: branch.id, path: branch.path, contract: error.contract});
    }
    if (errors.length !== entry.branches.length) continue;
    const branches = createComponentResponseBranches(outer.contract, projection, errors, {signal: config.signal});
    if (branches.kind !== 'component-response-branches') {
      refusals.push({selector: entry.selector, kind: branches.kind, rule: branches.rule, dimension: 'mapping-and-artifact'});
      continue;
    }
    responseBranches.set(key, branches);
  }
  const preparation = new ComponentSoapPreparation();
  for (const result of selected) {
    tick(); if (result.kind !== 'selected') continue;
    const projection = projections.get(JSON.stringify(result.contract.selector));
    if (!projection && config.recordProjections?.some(entry => JSON.stringify(entry.selector) === JSON.stringify(result.contract.selector))) continue;
    const branches = responseBranches.get(JSON.stringify(result.contract.selector));
    if (!branches && config.responseBranches?.some(entry => JSON.stringify(entry.selector) === JSON.stringify(result.contract.selector))) continue;
    const native = await prepareComponentSourceForOperation(result.contract, {service: config.service, port: config.port}, preparation, config.signal, projection, config.applicationGroups, branches);
    if (native.kind !== 'reconstructed-component') {refusals.push({selector: result.contract.selector, kind: native.kind, rule: native.rule, dimension: 'mapping-and-artifact'}); continue;}
    const stream = config.streams?.find(stream => JSON.stringify(stream.selector) === JSON.stringify(result.contract.selector));
    if (stream) {
      try {streams.set(native, planComponentStream(native, stream));}
      catch (error) {
        if (!(error instanceof TypeError) || !error.message.startsWith('checked-stream:')) throw error;
        refusals.push({selector: stream.selector, kind: 'unsupported', rule: error.message, dimension: 'mapping-and-artifact'});
        continue;
      }
    }
    expected.push(native);
  }
  const groupTargets = new Map<string, ApplicationGroupTarget>(), groupRecords = new Map<string, ApplicationGroupRecord>();
  for (const operation of expected) for (const mapping of operation.mappings) {
    if (mapping.kind !== 'component-mapping') continue;
    const groups = inspectComponentValueMapping(mapping, operation.contract).applicationGroups;
    for (const target of groups?.targets ?? []) groupTargets.set(target.target, target);
    for (const record of groups?.dispositions ?? []) groupRecords.set(record.source, record);
  }
  if (config.applicationGroups) {
    for (const [index, item] of (config.applicationGroups.names ?? []).entries()) if (!groupTargets.has(item.target))
      throw new TypeError(`applicationGroups.names[${index}]: unknown, stale or retained-ordered target ${item.target}`);
    const types = new Map<string, string>();
    for (const target of groupTargets.values()) {
      const previous = types.get(target.resolved.typeName);
      if (previous && previous !== target.target) throw new TypeError(`applicationGroups ${target.source}: typeName collision ${target.resolved.typeName}`);
      types.set(target.resolved.typeName, target.target);
    }
  }
  const applicationGroups = config.applicationGroups ? {targets: [...groupTargets.values()].sort((a,b)=>a.target.localeCompare(b.target,'en')),
    records: [...groupRecords.values()].sort((a,b)=>a.source.localeCompare(b.source,'en'))} : undefined;
  let layout: ReturnType<typeof prepareComponentLayout> | undefined;
  const generatedClients: GeneratedComponentClient[] = [];
  let gateway: Awaited<ReturnType<typeof generateComponentServiceGateway>> | undefined;
  if (!refusals.length) {
    try {layout = prepareComponentLayout(expected, projections, tick);}
    catch (error) {refusals.push({selector: config.selectors[0]!, kind: config.signal?.aborted ? 'cancelled' : 'unsupported',
      rule: error instanceof Error ? error.message : 'source-relocation', dimension: 'mapping-and-artifact'});}
    for (const operation of inspectComponentSourceService(expected)) {
      tick(); const generated = await generateComponentClient(operation, config.signal, streams.get(operation));
      if (generated.kind !== 'generated-component-client') refusals.push({selector: operation.contract.selector, kind: generated.kind, rule: generated.rule, dimension: 'mapping-and-artifact'});
      else generatedClients.push(generated);
    }
    if (!refusals.length && 'openapiFile' in outputs) {
      try {gateway = await generateComponentServiceGateway(expected, {...outputs, clientDir: outputs.clientDir ?? 'client',
        gatewayDir: outputs.gatewayDir ?? 'gateway', basePath: config.basePath ?? outputs.basePath, target: outputs.target,
        httpResponseHeaders: config.httpResponseHeaders, httpResponseHeaderNames: config.httpResponseHeaderNames,
        httpResponseStatusHeaderName: config.httpResponseStatusHeaderName, streams, signal: config.signal, emit: false});}
      catch (error) {
        const exhausted = expected.some(operation => inspectDirectOperation(operation.contract).context.budget.exhausted());
        if (!config.signal?.aborted && !exhausted) throw error;
        for (const operation of expected) refusals.push({selector: operation.contract.selector,
          kind: exhausted ? 'resource-limit' : 'cancelled', rule: exhausted ? 'request-budget' : 'cooperative-cancellation', dimension: 'mapping-and-artifact'});
      }
    }
  }
  return {expected, projections, responseBranches, streams, namespaces, refusals, layout, generatedClients, gateway, applicationGroups, wholeSourceLegality,
    ...(correctedSources ? {sourceCorrections: correctedSources.provenance} : {})};
}

function prepareComponentLayout(expected: readonly ReconstructedComponentSource[], projections: ReadonlyMap<string, ComponentRecordProjection>, tick: () => void) {
  const inspection = inspectDirectOperation(expected[0]!.contract), input = inspection.source;
  const wsdlDocumentation = wsdlSourceDocumentation(input.documents, amount => {tick(); inspection.context.budget.chargeWork(amount);});
  const inputs = new Set<SchemaInput>([input]);
  for (const projection of projections.values()) inputs.add(inspectDirectOperation(inspectComponentRecordProjection(projection).companion).source);
  for (const operation of expected) if (operation.responseBranches) for (const branch of inspectComponentResponseBranches(operation.responseBranches, operation.contract).errors)
    inputs.add(inspectDirectOperation(branch.contract).source);
  const resources = new Map<string, {input: SchemaInput; resource: SchemaInput['resources'][number]}>();
  for (const source of inputs) {
    // @constraints Local symlink aliases still require explicit consumer configuration; HTTP aliases are recorded offline.
    assertCanonicalSourceLayout(source, tick);
    for (const resource of source.resources) {
      tick(); const previous = resources.get(resource.uri);
      if (previous && (previous.resource.digest !== resource.digest || previous.resource.contentType !== resource.contentType || !Buffer.from(copyOriginalSchemaResource(previous.input, resource.uri, tick))
        .equals(Buffer.from(copyOriginalSchemaResource(source, resource.uri, tick))))) throw new Error('Conflicting original source snapshots');
      resources.set(resource.uri, {input: source, resource});
    }
  }
  const allResources = [...resources.values()].map(entry => entry.resource).sort((a, b) => a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0);
  const files = allResources.filter(resource => new URL(resource.uri).protocol === 'file:');
  const common = files.length ? commonSourceDirectory(fileURLToPath(files[0]!.uri), files.map(resource => fileURLToPath(resource.uri)), tick) : '';
  return {inspection, input, resources, allResources, common, wsdlDocumentation};
}

function componentInventory(config: CheckedComponentOptions, native: Awaited<ReturnType<typeof prepareComponentStages>>,
  report: import('./checkedPlanning.js').CheckedComponentPlan): CheckedInventory {
  const wsdlDocumentation = native.layout?.wsdlDocumentation ?? {};
  const operations = [...config.selectors.flatMap(selector => report.operations.filter(o => o.binding && JSON.stringify(o.portType) === JSON.stringify(selector.portType)
    && JSON.stringify(o.binding) === JSON.stringify(selector.binding) && o.operation === selector.operation)), ...report.operations.filter(o => !o.selected)]
    .map(operation => ({...operation, generated: operation.selected, executed: false, status: operation.selected ? 'generated' : 'unselected-not-assessed'}));
  return {model: 'checked-components-v1', assurance: config.qualificationScope ?? 'native-component-source-and-mapping', admitted: false,
    ...(native.applicationGroups ? {applicationGroups: native.applicationGroups} : {}),
    ...(Object.keys(wsdlDocumentation).length ? {wsdlDocumentation} : {}),
    selection: {selector: config.selectors[0]!, selectors: config.selectors, service: config.service, port: config.port}, operations};
}

async function emitComponentClient(config: CheckedComponentOptions, clientDir: string,
  native: Awaited<ReturnType<typeof prepareComponentStages>>, report: import('./checkedPlanning.js').CheckedComponentPlan,
  write: CheckedArtifactWriter = writeCheckedArtifact) {
  const {expected, projections, namespaces} = native;
  const tick = () => {if (config.signal?.aborted) throw new Error('Checked component generation cancelled');};
  if (!native.layout) throw new TypeError('Prepared source layout required');
  const {inspection, input, resources, allResources, common} = native.layout;
  const copied = new Map<string, string>();
  const destinations = new Set<string>();
  for (const resource of allResources) {
    const destination = new URL(resource.uri).protocol === 'file:'
      ? path.join(clientDir, 'source', 'files', path.relative(common, fileURLToPath(resource.uri)))
      : path.join(clientDir, 'source', 'metadata', createHash('sha256').update(resource.uri).digest('hex') + '.xml');
    const key = process.platform === 'win32' ? destination.toLowerCase() : destination;
    if (destinations.has(key)) throw new Error('Conflicting copied source destinations'); destinations.add(key);
    copied.set(resource.uri, destination);
  }
  const root = copied.get(input.root.uri)!;
  const relocated = (uri: string): string => new URL(uri).protocol === 'file:' && copied.has(uri) ? pathToFileURL(copied.get(uri)!).href : uri;
  const sourceResources: {uri: string; file: string; canonicalUri?: string; contentType?: string}[] = allResources
    .filter(resource => resource.uri !== input.root.uri || new URL(resource.uri).protocol !== 'file:' || resource.contentType !== undefined)
    .map(resource => ({uri: relocated(resource.uri), file: copied.get(resource.uri)!,
      ...(resource.contentType === undefined ? {} : {contentType: resource.contentType})}));
  for (const {input: source} of resources.values()) for (const [alias, uri] of source.resourceAliases) {
    if (alias !== uri && !sourceResources.some(r => r.uri === alias)) {
      const resource = allResources.find(resource => resource.uri === uri)!;
      sourceResources.push({uri: alias, file: copied.get(uri)!, canonicalUri: relocated(uri),
        ...(resource.contentType === undefined ? {} : {contentType: resource.contentType})});
    }
  }
  sourceResources.sort((a, b) => a.uri < b.uri ? -1 : a.uri > b.uri ? 1 : 0);
  const namespaceLocations = [...namespaces].map(([namespace, location]) => ({namespace,
    location: relocated(resolveResourceUri(location))}));
  tick();
  const contracts = await writeComponentServiceClient(expected, clientDir, config.signal, native.generatedClients, write, native.streams);
  for (const resource of allResources) {
    tick();
    write(copied.get(resource.uri)!, copyOriginalSchemaResource(resources.get(resource.uri)!.input, resource.uri, amount => inspection.context.budget.chargeWork(amount)));
  }
  const sourceRecords = allResources.map(resource => ({originalUri: resource.uri,
    logicalUri: relocated(resource.uri), file: path.relative(clientDir, copied.get(resource.uri)!).replaceAll('\\', '/'), digest: resource.digest,
    ...(resource.contentType === undefined ? {} : {contentType: resource.contentType}),
    aliases: [...new Set([...resources.values()].flatMap(({input: source}) => [...source.resourceAliases]
      .filter(([alias, uri]) => uri === resource.uri && alias !== uri).map(([alias]) => alias)))].sort()}));
  const inventory = componentInventory(config, native, report);
  write(path.join(clientDir, 'inventory.json'), JSON.stringify(inventory, null, 2) + '\n');
  // @why This generator-owned manifest must describe the current generation, including removal of corrections.
  const correctionManifest = path.join(clientDir, 'source-corrections.json');
  if (native.sourceCorrections) write(correctionManifest, JSON.stringify(native.sourceCorrections, null, 2) + '\n');
  else if (write === writeCheckedArtifact) fs.rmSync(correctionManifest, {force: true});
  const component = {source: root, capsules: Object.fromEntries(Object.entries(contracts).map(([name, file]) => [name, path.resolve(clientDir, file)])),
    sourceResources, sourceOrigins: config.sourceOrigins, ...(new URL(input.root.uri).protocol === 'file:' ? {} : {sourceUri: input.root.uri}),
    ...(namespaceLocations.length ? {namespaceLocations} : {}),
    ...(projections.size ? {recordSources: expected.filter(item => item.responseProjection).map(item => ({selector: item.contract.selector,
      source: copied.get(inspectDirectOperation(inspectComponentRecordProjection(item.responseProjection!).companion).source.root.uri)!}))} : {}),
    ...(native.responseBranches.size ? {branchSources: expected.flatMap(item => item.responseBranches
      ? inspectComponentResponseBranches(item.responseBranches, item.contract).errors.map(branch => ({selector: item.contract.selector, branch: branch.id,
        source: copied.get(inspectDirectOperation(branch.contract).source.root.uri)!})) : [])} : {}),
    ...((config.standardLibraries?.length || config.recordProjections?.some(item => item.standardLibraries?.length)
      || config.responseBranches?.some(item => item.branches.some(branch => branch.standardLibraries?.length)))
      ? {standardLibraries: [...new Set([...(config.standardLibraries ?? []), ...(config.recordProjections ?? []).flatMap(item => item.standardLibraries ?? []),
        ...(config.responseBranches ?? []).flatMap(item => item.branches.flatMap(branch => branch.standardLibraries ?? []))])].sort()} : {})};
  const relativeFile = (file: string) => path.relative(clientDir, file).replaceAll('\\', '/') || '.';
  const logical = (uri: string) => new URL(uri).protocol === 'file:' ? relativeFile(fileURLToPath(uri)) : uri;
  write(path.join(clientDir, 'source-resources.json'), JSON.stringify({version: 'checked-source-resources-v2', resources: sourceRecords,
    runtime: {localSource: relativeFile(component.source), fileRoots: ['.'],
      capsuleFiles: Object.fromEntries(Object.entries(component.capsules).map(([name, file]) => [name, relativeFile(file)])),
      sourceResources: component.sourceResources.map(resource => ({uri: logical(resource.uri), file: relativeFile(resource.file),
        ...(resource.canonicalUri === undefined ? {} : {canonicalUri: logical(resource.canonicalUri)}),
        ...(resource.contentType === undefined ? {} : {contentType: resource.contentType})})), sourceOrigins: component.sourceOrigins,
      ...(component.sourceUri === undefined ? {} : {sourceUri: component.sourceUri}),
      ...(component.namespaceLocations ? {namespaceLocations: component.namespaceLocations.map(location => ({...location, location: logical(location.location)}))} : {}),
      ...(component.recordSources ? {recordSources: component.recordSources.map(record => ({...record, source: relativeFile(record.source)}))} : {}),
      ...(component.branchSources ? {branchSources: component.branchSources.map(branch => ({...branch, source: relativeFile(branch.source)}))} : {}),
      ...(component.standardLibraries ? {standardLibraries: component.standardLibraries} : {})}}, null, 2) + '\n');
  return {inventory, component};
}
