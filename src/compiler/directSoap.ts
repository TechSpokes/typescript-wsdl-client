import {isApplicationUnmetered} from './semanticBudget.js';
import {normalizeHttpResponseHeaders, captureHttpResponseHeaders} from './httpResponseHeaders.js';
import type {HttpResponseObservation} from './httpResponseHeaders.js';
import type {CheckedPayloadDiagnostic} from './payloadDiagnostics.js';
import {directDataOwnership, directLimit} from './directExecutionPolicy.js';
/** Shared retained-operation SOAP exchange; profile-specific authority stays explicit. */
import {checkSemanticBudget} from './semanticBudget.js';
import {DataOwnershipLimitError} from './dataOwnership.js';
import {Agent} from 'node:http';
import {Agent as HttpsAgent} from 'node:https';
import {types, MIMEType} from 'node:util';
import {WSDL} from 'soap/lib/wsdl/index.js';
import {Client} from 'soap/lib/client.js';
import {HttpClient} from 'soap/lib/http.js';
import type {AxiosAdapter} from 'axios';
import {inspectDirectOperation} from './directOperation.js';
import type {DirectOperationContract} from './directOperation.js';
import {assessProjectionScalars, createDirectValueMapping, inspectDirectValueMapping, createComponentDirectionalMapping, inspectComponentValueMapping, sameScopedQNameWords} from './directValues.js';
import type {DirectApplicationValue, DirectValueMapping, ComponentValueMapping} from './directValues.js';
import {matchDirectProjection} from './directStructure.js';
import {decodeDirectXml, encodeDirectXml, decodeComponentXml, encodeComponentXml, DIRECT_XML_LIMITS} from './directCodec.js';
import type {DirectCodecFailure, DirectDecodedXml, DirectEncodedXml, ComponentDecodedXml, ComponentEncodedXml, DirectXmlLimits} from './directCodec.js';
import {prepareDirectSoapSource, prepareComponentSoapWsdl, DirectSoapSourceError, COMPONENT_SOAP_DISPATCH} from './directSoapSource.js';
import {isXmlNCName, resolveLexicalQName, SchemaLoadingError, syntaxElements, syntaxAttribute, WSDL_NAMESPACE} from '../loader/orderedSyntax.js';
import type {ExpandedName, SyntaxElement, SyntaxSource} from '../loader/orderedSyntax.js';
import type {ResolverUsage} from './semanticBudget.js';
import {decodeComponentRecordXml, inspectComponentRecordProjection} from './componentRecordProjection.js';
import type {ComponentRecordProjection, ComponentRecordDecodedXml} from './componentRecordProjection.js';
import {assessComponentSoapHeader, assessReceiverWrapper, ignoredSoapProcessingAttribute} from './soapHeaders.js';
import {decodeBufferedHttpEntity, BufferedHttpEntityError} from './bufferedHttpEntity.js';
import {fetchCertificateEntity, resolveWorkerClientCertificate} from './workerClientCertificate.js';
import {observedSoapEntityBase} from './soapReceiverUri.js';
import {buildUpstreamSoapRuntimeConfig, snapshotUpstreamSecurity} from '../util/upstreamSecurity.js';
import type {SoapRuntimeConfig} from '../util/upstreamSecurity.js';
import type {UpstreamSecurityConfig} from '../util/upstreamSecurityTypes.js';
import {encodeDeclaredComponentHeaders, assessDeclaredComponentHeaders, snapshotComponentHeaderProcessors, outgoingQNameHeaderScopesAgree} from './componentSoapHeaders.js';
import type {ComponentHeaderProcessors} from './componentSoapHeaders.js';
import {decodeComponentResponseBranchesXml, inspectComponentResponseBranches} from './componentResponseBranches.js';
import type {ComponentResponseBranches, ComponentApplicationErrorDecodedXml} from './componentResponseBranches.js';

const SOAP11 = 'http://schemas.xmlsoap.org/soap/envelope/';
export interface DirectSoapOptions {
  readonly service: ExpandedName;
  readonly port: string;
  readonly endpoint: string;
  /** Explicit authorization; WSDL addresses never grant permission. */
  readonly allowEndpoint: (endpoint: URL) => boolean;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
  readonly limits?: DirectXmlLimits;
  /** Every requested extension is refused by this first adapter. */
  readonly capabilities?: readonly string[];
}
export interface DirectSoapFailure {
  readonly http?: HttpResponseObservation;
  readonly kind: DirectCodecFailure['kind'] | 'transport' | 'protocol';
  readonly rule: string;
  readonly usage: ResolverUsage;
  readonly phase?: 'input' | 'response';
  readonly source?: SyntaxSource;
  readonly schemaPath?: string;
  readonly payloadPath?: string;
  readonly diagnostic?: CheckedPayloadDiagnostic;
}
/** Version-specific protocol metadata; application detail remains owned by native mappings.
 * @since 1.3.0
 */
export interface Soap12FaultMetadata {
  readonly version: '1.2';
  readonly code: ExpandedName;
  readonly subcodes: readonly ExpandedName[];
  readonly reasons: readonly Readonly<{lang: string; text: string}>[];
  readonly string: string;
  readonly node?: string;
  readonly role?: string;
}
/** SOAP 1.1 protocol fields retained when the selected operation supplies no matching detail.
 * @since 1.4.0
 */
export interface Soap11FaultMetadata {
  readonly version: '1.1';
  readonly code: ExpandedName;
  readonly string: string;
  readonly actor?: string;
}
type ProtocolFaultMetadata = Soap11FaultMetadata | Soap12FaultMetadata;
export type DeclaredSoapFault = Readonly<{name: string; code: ExpandedName; codeNode: SyntaxElement; string: string; actor?: string}> & Partial<Soap12FaultMetadata>;
/** A valid protocol fault without an application detail mapped by the selected operation.
 * @since 1.3.0
 * @constraints Unassessed detail remains only in responseBytes; no native value receipt is issued.
 */
export interface ComponentProtocolFault<F extends ProtocolFaultMetadata = ProtocolFaultMetadata> {
  readonly headerValues?: Readonly<Record<string, unknown>>;
  readonly processedHeaders?: readonly string[];
  readonly http?: HttpResponseObservation;
  readonly kind: 'soap-fault'; readonly admitted: false;
  readonly fault: F;
  readonly responseBytes: Uint8Array; readonly status: number; readonly usage: ResolverUsage;
  readonly ignoredHeaders?: readonly ExpandedName[];
}
type DecodedSoapResult<D> = DirectSoapFailure | Readonly<{
  headerValues?: Readonly<Record<string, unknown>>; processedHeaders?: readonly string[];
  http?: HttpResponseObservation;
  kind: 'soap-response' | 'soap-fault'; admitted: false;
  decoded: D;
  /** Actual bounded HTTP entity bytes, before any decoding; caller-owned data. */
  responseBytes: Uint8Array;
  status: number;
  fault?: DeclaredSoapFault;
  /** Unprocessed header blocks; their application semantics were not assessed. */
  ignoredHeaders?: readonly ExpandedName[];
  usage: ResolverUsage;
}>;
export interface ComponentApplicationErrorSoapResult {
  readonly http?: HttpResponseObservation;
  readonly kind: 'application-error'; readonly branch: string; readonly admitted: false;
  readonly decoded: ComponentApplicationErrorDecodedXml;
  readonly responseBytes: Uint8Array; readonly status: number; readonly usage: ResolverUsage;
  readonly ignoredHeaders?: readonly ExpandedName[];
}
export interface ComponentHeaderFaultAssessment {
  readonly kind: 'soap-header-fault'; readonly admitted: false;
  readonly headerFaults: Readonly<Record<string, unknown>>;
  readonly headerValues?: Readonly<Record<string, unknown>>; readonly processedHeaders?: readonly string[];
  readonly ignoredHeaders?: readonly ExpandedName[]; readonly usage: ResolverUsage;
}
export interface ComponentHeaderFaultResult extends ComponentHeaderFaultAssessment {
  readonly responseBytes: Uint8Array; readonly status: number; readonly http?: HttpResponseObservation;
}
type SoapResult<D> = DecodedSoapResult<Exclude<D, ComponentApplicationErrorDecodedXml>> | ComponentProtocolFault | ComponentApplicationErrorSoapResult | ComponentHeaderFaultResult;
/** Complete transport acceptance; no application output or business-success claim.
 * @since 1.6.3
 */
export interface SoapAcknowledgement {
  readonly kind: 'soap-acknowledgement'; readonly admitted: false; readonly status: number;
  readonly responseBytes: Uint8Array; readonly usage: ResolverUsage; readonly http?: HttpResponseObservation;
}
export type DirectSoapResult = DecodedSoapResult<DirectDecodedXml>;
export type ComponentSoapResult = DecodedSoapResult<ComponentDecodedXml> | ComponentProtocolFault | SoapAcknowledgement | ComponentHeaderFaultResult;
export type ComponentRecordSoapResult = DecodedSoapResult<ComponentDecodedXml | ComponentRecordDecodedXml> | ComponentProtocolFault | SoapAcknowledgement | ComponentHeaderFaultResult;
export type ComponentResponseBranchesSoapResult = ComponentRecordSoapResult | ComponentApplicationErrorSoapResult;
/** Opaque handle issued by the Workers-only certificate binding entry point. */
export interface WorkerClientCertificate {readonly kind: 'cloudflare-mtls'}
export interface ComponentSoapOptions extends Omit<DirectSoapOptions, 'endpoint' | 'allowEndpoint'> {
  readonly workerClientCertificate?: WorkerClientCertificate;
  readonly headerValues?: Readonly<Record<string, unknown>>;
  readonly headerProcessors?: ComponentHeaderProcessors;
  /** Established runtime credential configuration; metadata credentials remain a separate sink. */
  readonly upstream?: UpstreamSecurityConfig;
  /** Explicit bounded HTTP observation; an empty selection observes only status. */
  readonly httpResponseHeaders?: readonly string[];
  readonly endpoint?: string;
  /** Optional restriction; omission permits only the configured or selected address. */
  readonly allowEndpoint?: (endpoint: URL) => boolean;
  /** Additional caller-owned PEM trust anchor; certificate and hostname verification remain enabled. */
  readonly ca?: string;
}
class Stop extends Error {
  constructor(readonly kind: DirectSoapFailure['kind'], readonly rule: string, readonly phase?: 'input' | 'response') {super(rule);}
}
const same = (a: ExpandedName, b: ExpandedName) => a.namespace === b.namespace && a.local === b.local;

/** Transport-binding timestamps do not imply a UsernameToken or a message signature. */
function checkedTimestamp(): string {
  const created = new Date(), expires = new Date(created.getTime() + 600_000);
  return '<wsse:Security xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd"'
    + ' xmlns:wsu="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd">'
    + '<wsu:Timestamp><wsu:Created>' + created.toISOString() + '</wsu:Created><wsu:Expires>' + expires.toISOString()
    + '</wsu:Expires></wsu:Timestamp></wsse:Security>';
}

/** Shared entry guard: consumers must call before reading any SOAP option. */
export function directSoapOptionsShape(options: unknown, check: () => void, additional: readonly string[] = []): string | undefined {

  if (!options || typeof options !== 'object' || types.isProxy(options)
    || ![null, Object.prototype].includes(Object.getPrototypeOf(options) as object | null)) return 'data-only SOAP options required';
  const allowed = new Set(['service', 'port', 'endpoint', 'allowEndpoint', 'signal', 'timeoutMs', 'limits', 'capabilities', ...additional]);
  for (const key of Reflect.ownKeys(options)) {
    check();
    const descriptor = Object.getOwnPropertyDescriptor(options, key);
    if (typeof key !== 'string' || !allowed.has(key) || !descriptor || !('value' in descriptor)) return 'SOAP option or capability';
  }
  return undefined;
}

/** Authentication and fresh-value validation precede dependency bootstrap and all HTTP I/O. */
export async function exchangeDirectSoap(contract: DirectOperationContract, inputMapping: unknown, application: unknown,
  options: DirectSoapOptions): Promise<DirectSoapResult> {
  const input = inspectDirectValueMapping(inputMapping, contract);
  const result = await exchangeSoap<DirectValueMapping, DirectDecodedXml>(contract, input, application, options, {
    component: false, encode: encodeDirectXml, decode: decodeDirectXml, create: createDirectValueMapping,
    prepare: async (selection, check) => {
      const {source} = inspectDirectOperation(contract);
      const {wsdlText} = prepareDirectSoapSource(contract, selection, check);
      const wsdl = new WSDL(wsdlText, source.root.uri, {wsdl_options: {overrideImportLocation: () => {throw new Stop('unsupported', 'dependency import forbidden');}}});
      await new Promise<void>((resolve, reject) => wsdl.onReady(error => error ? reject(error) : resolve()));
      return wsdl;
    },
  });
  if (result.kind === 'soap-fault' && !('decoded' in result)) throw new TypeError('Component fault on direct profile');
  if (result.kind === 'application-error' || result.kind === 'soap-acknowledgement' || result.kind === 'soap-header-fault') throw new TypeError('Component outcome on direct profile');
  return result;
}

/** Execute one authenticated component mapping through the existing SOAP client and native XML checks.
 * @remarks HTTPS retains peer verification with optional runtime client credentials. Existing security builders
 *   prepare tokens/signatures before final native request validation. Incoming security semantics require their
 *   explicit owner; a declared header and schema validation alone never acknowledge a mandatory block.
 *   Optional caller restrictions narrow the selected/configured endpoint. No gateway or source admission is granted here.
 * @returns A validated response/fault or explicit failure, with owned work and connections closed.
 * @throws TypeError For foreign native handles. Invalid explicit timer/XML capacities throw RangeError.
 */
export function exchangeComponentSoap(contract: DirectOperationContract, inputMapping: unknown, application: unknown,
  options: ComponentSoapOptions): Promise<ComponentSoapResult>;
export function exchangeComponentSoap(contract: DirectOperationContract, inputMapping: unknown, application: unknown,
  options: ComponentSoapOptions, responseProjection: ComponentRecordProjection | undefined, soap11ProtocolFaults?: boolean): Promise<ComponentRecordSoapResult>;
export function exchangeComponentSoap(contract: DirectOperationContract, inputMapping: unknown, application: unknown,
  options: ComponentSoapOptions, responseProjection: ComponentRecordProjection | undefined, soap11ProtocolFaults: boolean,
  responseBranches: ComponentResponseBranches): Promise<ComponentResponseBranchesSoapResult>;
export async function exchangeComponentSoap(contract: DirectOperationContract, inputMapping: unknown, application: unknown,
  options: ComponentSoapOptions, responseProjection?: ComponentRecordProjection, soap11ProtocolFaults = true,
  responseBranches?: ComponentResponseBranches): Promise<ComponentResponseBranchesSoapResult> {
  const {mapping: input} = inspectComponentValueMapping(inputMapping, contract);
  if (responseBranches !== undefined) {
    const owned = inspectComponentResponseBranches(responseBranches, contract);
    if (responseProjection !== owned.success) throw new TypeError('Response branches require their exact success projection');
    return exchangeSoap<ComponentValueMapping | ComponentResponseBranches, ComponentDecodedXml | ComponentRecordDecodedXml | ComponentApplicationErrorDecodedXml>(contract, input, application, options, {
      component: true, soap11ProtocolFaults,
      encode(owner, mapping, value, controls) {
        if (mapping.kind !== 'component-mapping') throw new TypeError('SOAP input requires the native input mapping');
        return encodeComponentXml(owner, mapping, value, controls);
      },
      decode(owner, mapping, bytes, controls) {
        if (mapping.kind === 'component-response-branches') return decodeComponentResponseBranchesXml(owner, mapping, bytes, controls);
        return decodeComponentXml(owner, mapping, bytes, {...controls, selectPayload(root) {
          const selected = controls.selectPayload(root);
          if (selected.mapping.kind !== 'component-mapping') throw new TypeError('Normal component decoding requires its exact mapping');
          return {payload: selected.payload, mapping: selected.mapping};
        }});
      },
      create(owner, direction, controls) {
        return direction.kind === 'output' ? responseBranches : createComponentDirectionalMapping(owner, input, direction, controls);
      },
      prepare: (selection, check) => prepareComponentSoapWsdl(contract, selection, check),
    });
  }
  if (responseProjection !== undefined) {
    inspectComponentRecordProjection(responseProjection, contract);
    return exchangeSoap<ComponentValueMapping | ComponentRecordProjection, ComponentDecodedXml | ComponentRecordDecodedXml>(contract, input, application, options, {
      component: true, soap11ProtocolFaults,
      encode(owner, mapping, value, controls) {
        if (mapping.kind !== 'component-mapping') throw new TypeError('SOAP input requires the native input mapping');
        return encodeComponentXml(owner, mapping, value, controls);
      },
      decode(owner, mapping, bytes, controls) {
        if (mapping.kind === 'component-record-projection') return decodeComponentRecordXml(owner, mapping, bytes, controls);
        return decodeComponentXml(owner, mapping, bytes, {...controls, selectPayload(root) {
          const selected = controls.selectPayload(root);
          if (selected.mapping.kind !== 'component-mapping') throw new TypeError('Normal component decoding requires its exact mapping');
          return {payload: selected.payload, mapping: selected.mapping};
        }});
      },
      create(owner, direction, controls) {
        return direction.kind === 'output' ? responseProjection : createComponentDirectionalMapping(owner, input, direction, controls);
      },
      prepare: (selection, check) => prepareComponentSoapWsdl(contract, selection, check),
    });
  }
  return exchangeSoap<ComponentValueMapping, ComponentDecodedXml>(contract, input, application, options, {
    component: true, soap11ProtocolFaults, encode: encodeComponentXml, decode: decodeComponentXml,
    create: (owner,direction,controls)=>createComponentDirectionalMapping(owner,input,direction,controls),
    prepare: (selection, check) => prepareComponentSoapWsdl(contract, selection, check),
  });
}

interface ExchangeProfile<M extends DirectValueMapping | ComponentValueMapping | ComponentRecordProjection | ComponentResponseBranches,
  D extends DirectDecodedXml | ComponentDecodedXml | ComponentRecordDecodedXml | ComponentApplicationErrorDecodedXml> {
  component: boolean;
  soap11ProtocolFaults?: boolean;
  encode(contract: DirectOperationContract, mapping: M, value: unknown, options: {signal?: AbortSignal; limits: DirectXmlLimits}):
    DirectEncodedXml | ComponentEncodedXml | DirectCodecFailure;
  decode(contract: DirectOperationContract, mapping: M, bytes: Uint8Array, options: {signal?: AbortSignal; limits: DirectXmlLimits;
    componentResponseEncoding?: {charset?: string; baseUri?: string};
    uri: string; selectPayload: (root: SyntaxElement) => {payload: SyntaxElement; mapping: M}}): D | DirectCodecFailure;
  create(contract: DirectOperationContract, direction: M['direction'], options: {signal?: AbortSignal}): M | DirectCodecFailure;
  prepare(selection: {service: ExpandedName; port: string}, check: () => void): Promise<WSDL>;
}
async function exchangeSoap<M extends DirectValueMapping | ComponentValueMapping | ComponentRecordProjection | ComponentResponseBranches,
  D extends DirectDecodedXml | ComponentDecodedXml | ComponentRecordDecodedXml | ComponentApplicationErrorDecodedXml>(
  contract: DirectOperationContract, input: M, application: unknown, options: ComponentSoapOptions,
  profile: ExchangeProfile<M, D>): Promise<SoapResult<D> | SoapAcknowledgement> {
  const soap12 = profile.component && contract.binding.version === '1.2';
  const {context} = inspectDirectOperation(contract);
  if (input.direction.kind !== 'input') throw new TypeError('SOAP request requires the exact input mapping');
  const {budget} = context;
  let http: HttpResponseObservation | undefined;
  const fail = (kind: DirectSoapFailure['kind'], rule: string, phase?: 'input' | 'response'): DirectSoapFailure => Object.freeze({kind, rule,
    ...(http ? {http} : {}),
    ...(profile.component && phase ? {phase} : {}), usage: Object.freeze({...budget.usage()})});
  let signal: AbortSignal | undefined;
  const check = () => {checkSemanticBudget(budget); if (signal?.aborted) throw new Stop('cancelled', 'cooperative-cancellation');};
  const stop = (kind: DirectSoapFailure['kind'], rule: string): never => {throw new Stop(kind, rule);};
  let agent: Agent | undefined;
  let controller: AbortController | undefined;
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  let credentialConfigured = false;
  const abort = () => controller?.abort();
  try {
    check();
    // Options are a closed capability surface. Never silently discard security,
    // headers, endpoint agents, redirects, streaming or other caller extensions.
    const optionRule = directSoapOptionsShape(options, check, profile.component ? ['ca', 'httpResponseHeaders', 'upstream', 'headerValues', 'headerProcessors', 'workerClientCertificate'] : []);
    if (optionRule) return fail('unsupported', optionRule);
    let selection: readonly string[] | undefined;
    try {selection = profile.component ? normalizeHttpResponseHeaders(options.httpResponseHeaders) : undefined;}
    catch {return fail('unsupported', 'httpResponseHeaders selection');}
    signal = options.signal;
    if (signal !== undefined && !(signal instanceof AbortSignal)) return fail('unsupported', 'native AbortSignal required');
    const allowEndpoint = options.allowEndpoint;
    let upstream: UpstreamSecurityConfig | undefined;
    try {upstream = profile.component && options.upstream !== undefined ? snapshotUpstreamSecurity(options.upstream) : undefined;}
    catch {return fail('unsupported', 'runtime security configuration');}
    check();
    let selectedEndpoint = options.endpoint ?? (upstream?.endpointEnv ? process.env[upstream.endpointEnv] : undefined);
    if (profile.component && selectedEndpoint === undefined) {
      selectedEndpoint = selectedComponentSoapAddress(contract, options);
      if (!selectedEndpoint) return fail('unsupported', 'Select one SOAP service/port address or supply an endpoint override');
    }
    const config = directDataOwnership(budget).freeze(directDataOwnership(budget).snapshot({service: options.service, port: options.port, endpoint: selectedEndpoint,
      timeoutMs: options.timeoutMs ?? (profile.component || isApplicationUnmetered(budget) ? 0 : 15_000), limits: options.limits ?? {},
      ca: options.ca, capabilities: options.capabilities ?? []}));
    if (!Array.isArray(config.capabilities) || config.capabilities.length) return fail('unsupported', 'SOAP capability');
    if (!Number.isSafeInteger(config.timeoutMs) || config.timeoutMs < 0 || config.timeoutMs > 2_147_483_647) throw new RangeError('SOAP timeout must be a positive timer integer');
    const limits = {maxBytes: directLimit(budget, DIRECT_XML_LIMITS.maxBytes), maxDepth: directLimit(budget, DIRECT_XML_LIMITS.maxDepth),
      maxNodes: directLimit(budget, DIRECT_XML_LIMITS.maxNodes), maxText: directLimit(budget, DIRECT_XML_LIMITS.maxText), ...config.limits};
    for (const [key, value] of Object.entries(limits)) {
      if (!['maxBytes', 'maxDepth', 'maxNodes', 'maxText'].includes(key) || !Number.isSafeInteger(value) || value < 1) throw new RangeError('Invalid SOAP XML limit');
    }
    if (typeof config.endpoint !== 'string' || typeof config.port !== 'string' || !isXmlNCName(config.port)
      || !config.service || typeof config.service.namespace !== 'string' || !isXmlNCName(config.service.local)) return fail('unsupported', 'explicit SOAP selection');
    let endpoint: URL;
    try {endpoint = new URL(config.endpoint);} catch {return fail('unsupported', 'explicit HTTP(S) endpoint required');}
    const certificate = options.workerClientCertificate === undefined ? undefined : resolveWorkerClientCertificate(options.workerClientCertificate);
    if (options.workerClientCertificate !== undefined && (!certificate || endpoint.protocol !== 'https:' || config.ca !== undefined ||
        ['client-ssl', 'client-ssl-pfx', 'ntlm'].includes(upstream?.profile ?? '')))
      return fail('unsupported', 'invalid Worker client certificate transport');
    if (profile.component) {
      if (!['http:', 'https:'].includes(endpoint.protocol) || endpoint.username || endpoint.password || endpoint.hash) return fail('unsupported', 'explicit HTTP(S) endpoint required');
      if (config.ca !== undefined && (typeof config.ca !== 'string' || endpoint.protocol !== 'https:')) return fail('unsupported', 'HTTPS PEM trust anchor required');
      const policy = contract.policy;
      if (!policy) return fail('unsupported', 'component policy authority required');
      if (policy.kind === 'https-transport') {
        if (endpoint.protocol !== 'https:') return fail('unsupported', 'policy requires HTTPS');
        if (policy.requireClientCertificate && !certificate && !['client-ssl', 'client-ssl-pfx'].includes(upstream?.profile ?? '')) return fail('unsupported', 'policy requires client credentials');
        if (!['Strict', 'Lax'].includes(policy.layout)) return fail('unsupported', 'message security layout capability required');
      }
      if (['client-ssl', 'client-ssl-pfx'].includes(upstream?.profile ?? '') && endpoint.protocol !== 'https:') return fail('unsupported', 'client credentials require HTTPS');
    } else if (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1' || !endpoint.port || endpoint.port === '1'
      || endpoint.username || endpoint.password || endpoint.hash || endpoint.search) return fail('unsupported', 'owned loopback HTTP endpoint required');
    if (!(profile.component && allowEndpoint === undefined)
      && (typeof allowEndpoint !== 'function' || allowEndpoint(new URL(endpoint.href)) !== true)) return fail('unsupported', 'endpoint authorization');
    const action = contract.binding.action;
    const rpc = contract.binding.style === 'rpc';

    if (/[^\x20-\x21\x23-\x7e]|\\/.test(action)) return fail('unsupported', 'unsafe SOAPAction');
    const encoded = profile.encode(contract, input, application, {signal, limits});
    if (!('bytes' in encoded)) return fail(encoded.kind, encoded.rule, 'input');
    const scopedOperands = 'operands' in encoded.expanded.validated && encoded.expanded.validated.operands
      .some(operand => operand.builtin.local === 'QName' && operand.retainLexical) ? encoded.expanded.validated.operands : undefined;
    let headerProcessors: ComponentHeaderProcessors | undefined;
    try {headerProcessors = profile.component && options.headerProcessors !== undefined ? snapshotComponentHeaderProcessors(options.headerProcessors) : undefined;}
    catch {return fail('unsupported', 'explicit SOAP header processors required');}
    if (headerProcessors && Object.keys(headerProcessors).some(id => !contract.headers?.some(header => header.direction === 'output' && header.id === id)))
      return fail('unsupported', 'unknown incoming SOAP header declaration');
    const declaredHeaders = profile.component ? encodeDeclaredComponentHeaders(contract, input as ComponentValueMapping, options.headerValues, {signal, limits}) : undefined;
    if (declaredHeaders && declaredHeaders.kind !== 'encoded-component-headers') return fail(declaredHeaders.kind, declaredHeaders.rule, 'input');
    let runtimeSecurity: SoapRuntimeConfig | undefined;
    try {runtimeSecurity = upstream === undefined ? undefined : buildUpstreamSoapRuntimeConfig(upstream);}
    catch {return fail('unsupported', 'runtime security configuration');}
    credentialConfigured = runtimeSecurity !== undefined;
    const extraHeaders = runtimeSecurity?.options?.extraHeaders ?? {};
    if (Object.keys(extraHeaders).some(name => ['content-type', 'soapaction', 'host', 'content-length', 'transfer-encoding', 'connection', 'expect', 'upgrade'].includes(name.toLowerCase())))
      return fail('unsupported', 'runtime header conflicts with transport ownership');
    if (['basic', 'bearer', 'ntlm'].includes(runtimeSecurity?.profile ?? '') && Object.keys(extraHeaders).some(name => name.toLowerCase() === 'authorization'))
      return fail('unsupported', 'conflicting runtime authentication header');
    // @constraints One-way input supplies only the XML parser; protocol selection below must never admit an application body.
    const output = contract.pattern === 'one-way' ? input : profile.create(contract, {kind: 'output'}, {signal});
    if (!('direction' in output)) return fail(output.kind, output.rule);
    const faults = new Map<string, M>();
    for (const fault of contract.faults) {
     check(); const mapping = profile.create(contract, {kind: 'fault', name: fault.name}, {signal});
      if (!('direction' in mapping)) return fail(mapping.kind, mapping.rule);
      faults.set(fault.name, mapping);
    }
    const policyTimestamp = profile.component && contract.policy?.kind === 'https-transport' && contract.policy.includeTimestamp;
    const messageSecurity = policyTimestamp || ['ws-security-username-token', 'x509'].includes(runtimeSecurity?.profile ?? '');
    const signing = runtimeSecurity?.profile === 'x509';
    const {bodyRoot} = soapProtocolSelection(contract, profile.component, check, stop, undefined, {headers: messageSecurity || !!declaredHeaders?.blocks.length, signedBody: signing});
    const wsdl = await profile.prepare(config, check);
    check();
    // @why node-soap's RPC writer would wrap `_xml` as a parameter. This private
    //   instance retains its selected method/transport while native bytes own RPC construction.
    const rpcArguments = Object.freeze({});
    if (rpc) wsdl.objectToRpcXML = (name, args) => {
      check();
      if (name !== (profile.component ? COMPONENT_SOAP_DISPATCH.operation : contract.selector.operation) || args !== rpcArguments) stop('protocol', 'dependency RPC selection mismatch');
      return Buffer.from(encoded.bytes).toString('utf8');
    };
    // HTTP and codec byte limits bound buffering and output copies directly.
    const ntlm = runtimeSecurity?.profile === 'ntlm';
    if (!certificate) agent = endpoint.protocol === 'https:' ? new HttpsAgent({keepAlive: ntlm, maxSockets: 1, rejectUnauthorized: true,
      ...runtimeSecurity?.tls, ...(config.ca === undefined ? {} : {ca: [config.ca,
        ...(runtimeSecurity?.tls?.ca === undefined ? [] : Array.isArray(runtimeSecurity.tls.ca) ? runtimeSecurity.tls.ca : [runtimeSecurity.tls.ca])]})}) : new Agent({keepAlive: ntlm, maxSockets: 1});
    controller = new AbortController();
    signal?.addEventListener('abort', abort, {once: true});
    if (config.timeoutMs > 0) deadline = setTimeout(() => {timedOut = true; controller!.abort();}, config.timeoutMs);
    const complete = new Error('direct raw response captured');
    type ObservedEntity = {bytes: Buffer; status: number; contentType: string; encoding: string; retrievalUri?: string; contentLocation?: string};
    let response: ObservedEntity | undefined;
    let hookFailure: unknown;
    let authenticationAttempts = 0;
    class BufferedHttp extends HttpClient {
      override request(url: string, data: string, callback: (error: unknown) => void, headers: Record<string, string>, _options: Record<string, unknown>) {
        try {
         check();
          if (url !== endpoint.href || (soap12 ? headers.SOAPAction !== undefined || headers['Content-Type'] !== requestContentType
            : headers.SOAPAction !== `"${action}"` || headers['Content-Type'] !== 'text/xml; charset=utf-8')) stop('protocol', 'dependency dispatch mismatch');

          if (Buffer.byteLength(data) > limits.maxBytes) stop('resource-limit', 'SOAP request byte limit');
          const outgoing = profile.decode(contract, input, Buffer.from(data), {signal, limits,
            uri: 'urn:typescript-wsdl-client:outgoing-soap', selectPayload: root => {
              const payload = bodyRoot(root);
              if (declaredHeaders?.kind === 'encoded-component-headers'
                && !outgoingQNameHeaderScopesAgree(contract, root, declaredHeaders.blocks, {signal, limits}))
                throw new Stop('value-invalid', 'qname-header-namespace-scope-changed', 'input');
              if (profile.component && contract.policy?.kind === 'https-transport' && contract.policy.includeTimestamp) {
                const security = syntaxElements(root, soap12 ? 'http://www.w3.org/2003/05/soap-envelope' : SOAP11, 'Header')
                  .flatMap(header => syntaxElements(header, 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd', 'Security'));
                const stamps = security.flatMap(header => syntaxElements(header, 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd', 'Timestamp'));
                if (stamps.length !== 1) stop('unsupported', 'policy requires generated timestamp');
              }
              return {payload, mapping: input};
            }});
          if (!('validated' in outgoing)) stop(outgoing.kind, outgoing.rule);
          if ('validated' in outgoing && scopedOperands &&
            (!('operands' in outgoing.validated) || !sameScopedQNameWords(scopedOperands,
              outgoing.validated.operands, amount => {check(); budget.chargeWork(amount);})))
            throw new Stop('value-invalid', 'qname-namespace-scope-changed', 'input');
         check();
        } catch (error) {
          hookFailure = error; callback(complete);
          // The dependency ignores this return value; no HTTP request is made.
          const rejected = Promise.reject(complete);
          void rejected.catch(() => {});
          return rejected;
        }
        const adapter: AxiosAdapter | undefined = certificate && (async config => {
          const entity = await fetchCertificateEntity(certificate, url, data, headers, controller!.signal, limits.maxBytes);
          return {config, status: entity.status, statusText: '', headers: entity.headers, data: entity.bytes};
        });
        return super.request(url, data, (error: unknown, res: {status: number; headers: Record<string, unknown>;
          request?: {res?: {rawHeaders?: readonly string[]}}} | undefined, bytes: unknown) => {
          // Never throw through HttpClient's detached then-handler.
          try {
            // Some transports reject without a Node error code, including workerd on TLS failure.
            if (error) hookFailure ??= profile.component && !ntlm && error instanceof Error && !('code' in error) && !(error instanceof BufferedHttpEntityError)
              ? new Stop('transport', 'HTTP exchange failed') : error;
            else if (!res || !Buffer.isBuffer(bytes)) stop('transport', 'raw response bytes unavailable');
            else {
              if (selection !== undefined) http = captureHttpResponseHeaders(res.status, res.headers, selection);
              const location = res.headers['content-location'];
              if (profile.component && soap12) {
                const raw = res.request?.res?.rawHeaders ?? [];
                let count = 0;
                for (let index = 0; index < raw.length; index += 2) {check(); if (raw[index]?.toLowerCase() === 'content-location') count++;}
                // Fetch combines repeated fields. A literal comma and a combined Content-Location are indistinguishable.
                if (count > 1 || Array.isArray(location) && location.length !== 1 || certificate && typeof location === 'string' && location.includes(','))
                  stop('protocol', 'ambiguous HTTP Content-Location');
              }
              response = {bytes, status: res.status, contentType: String(res.headers['content-type'] ?? ''), encoding: String(res.headers['content-encoding'] ?? ''),
                ...(profile.component ? {retrievalUri: url, ...(location === undefined ? {} : {contentLocation: String(Array.isArray(location) ? location[0] : location)})} : {})};
            }
            check();
          } catch (failure) {hookFailure = failure;}
          // No response object/data on this sentinel: node-soap cannot enter
          // xmlToObject, including its special err.response parsing path.
          callback(complete);
        }, headers, {...(adapter && {adapter}), responseType: 'arraybuffer', decompress: false, maxRedirects: 0, maxContentLength: limits.maxBytes,
          maxBodyLength: limits.maxBytes, proxy: false, httpAgent: agent, httpsAgent: agent, signal: controller!.signal, timeout: config.timeoutMs,
          ...(ntlm ? {ntlm: true, username: _options.username, password: _options.password, domain: _options.domain, workstation: _options.workstation,
            validateStatus: (status: number) => status !== 401,
            transformRequest: [(body: unknown) => {
              check();
              if (body !== data) stop('protocol', 'authentication request body changed');
              if (++authenticationAttempts > 3) stop('transport', 'NTLM authentication attempt limit');
              budget.chargeWork(Buffer.byteLength(data));
              return data;
            }]} : {})});
      }
    }
    const requestContentType = soap12 ? 'application/soap+xml; charset=utf-8' + (action ? `; action="${action}"` : '') : 'text/xml; charset=utf-8';
    const client = new Client(wsdl, endpoint.href, {httpClient: new BufferedHttp(), ...(soap12 ? {forceSoap12Headers: true} : {})});
    if (declaredHeaders?.kind === 'encoded-component-headers') for (const block of declaredHeaders.blocks) client.addSoapHeader(block.xml);
    if (runtimeSecurity?.security) {
      const security = runtimeSecurity.security;
      client.setSecurity(runtimeSecurity.tls ? {toXML: () => policyTimestamp ? checkedTimestamp() : ''} : runtimeSecurity.profile === 'ws-security-username-token' && soap12
        ? {toXML: () => security.toXML!().replace(/^<wsse:Security soap:actor=/, '<wsse:Security soap:role=')}
        : policyTimestamp && ['basic', 'bearer', 'ntlm'].includes(runtimeSecurity.profile) ? {
          addHeaders: headers => security.addHeaders?.(headers), addOptions: controls => security.addOptions?.(controls),
          toXML: () => checkedTimestamp(),
        } : security);
    } else if (policyTimestamp) client.setSecurity({toXML: checkedTimestamp});
    // Every lookup is own and explicit; the dependency's first-port shortcut is
    // never consulted. Source checks above bind these names to the native handle.
    const own = (object: object, key: string): unknown => Object.getOwnPropertyDescriptor(object, key)?.value;
    const service = own(client, profile.component ? COMPONENT_SOAP_DISPATCH.service : config.service.local);
    const port = service && typeof service === 'object' ? own(service, profile.component ? COMPONENT_SOAP_DISPATCH.port : config.port) : undefined;
    const method = port && typeof port === 'object' ? own(port, profile.component ? COMPONENT_SOAP_DISPATCH.operation : contract.selector.operation) : undefined;
    if (typeof method !== 'function') return fail('unsupported', 'dependency selected method unavailable');
    check();
    await new Promise<void>((resolve, reject) => method(rpc ? rpcArguments : {_xml: Buffer.from(encoded.bytes).toString('utf8')}, (error: unknown) => error === complete ? resolve() : reject(error), {},
      {...extraHeaders, ...(soap12 ? {'Content-Type': requestContentType} : {SOAPAction: `"${action}"`})}));
    check();
    if (timedOut) return fail('transport', 'SOAP deadline exceeded');
    if (hookFailure) throw hookFailure;
    if (!response) return fail('transport', 'incomplete HTTP response');
    const observed: ObservedEntity = response;
    if (contract.pattern === 'one-way') {
      if ([200, 202, 204].includes(observed.status)) {
        if (observed.bytes.byteLength) return fail('protocol', 'one-way-response-body', 'response');
        if (observed.encoding && observed.encoding.toLowerCase() !== 'identity') return fail('unsupported', 'HTTP compression');
        return Object.freeze({kind: 'soap-acknowledgement', admitted: false, status: observed.status,
          responseBytes: new Uint8Array(0), usage: Object.freeze({...budget.usage()}), ...(http ? {http} : {})});
      }
      if (!(observed.status === 500 || soap12 && observed.status === 400) || !observed.bytes.byteLength) return fail('transport', 'SOAP HTTP status');
    }
    const decodedEntity = profile.component ? await decodeBufferedHttpEntity(observed.bytes, observed.encoding,
      {maxBytes: limits.maxBytes, signal: controller.signal, check: amount => {budget.chargeWork(amount ?? 1); check();}}) : observed.bytes;
    if (timedOut) return fail('transport', 'SOAP deadline exceeded');
    const assessed = assessSoapResponse(contract, output, faults, decodedEntity, profile, {signal, limits, uri: endpoint.href,
      ...(profile.component ? {headerMapping: input as ComponentValueMapping, headerProcessors} : {}),
      responseMetadata: {status: observed.status, contentType: observed.contentType, contentEncoding: profile.component ? 'identity' : observed.encoding,
        ...(observed.retrievalUri === undefined ? {} : {retrievalUri: observed.retrievalUri}),
        ...(observed.contentLocation === undefined ? {} : {contentLocation: observed.contentLocation})}});
    if (!('admitted' in assessed)) return http ? Object.freeze({...assessed, http}) : assessed;
    if (assessed.kind === 'soap-header-fault') return Object.freeze({...assessed, responseBytes: new Uint8Array(observed.bytes), status: observed.status, ...(http ? {http} : {})});
    const headerObservation = {...(assessed.headerValues ? {headerValues: assessed.headerValues} : {}), ...(assessed.processedHeaders ? {processedHeaders: assessed.processedHeaders} : {})};
    if (assessed.kind === 'application-error') {
      if (assessed.decoded?.kind !== 'component-application-error-decoded') throw new TypeError('Native application error receipt required');
      return Object.freeze({kind: 'application-error', branch: assessed.decoded.branch, admitted: false, ...headerObservation, ...(http ? {http} : {}),
        decoded: assessed.decoded as ComponentApplicationErrorDecodedXml, responseBytes: new Uint8Array(observed.bytes), status: observed.status,
        usage: assessed.usage, ...(assessed.ignoredHeaders ? {ignoredHeaders: assessed.ignoredHeaders} : {})});
    }
    if (assessed.decoded === undefined) {
      if (!profile.component || !assessed.fault || 'name' in assessed.fault) throw new TypeError('Missing decoded SOAP response');
      return Object.freeze({kind: 'soap-fault' as const, admitted: false as const, ...headerObservation, fault: assessed.fault, ...(http ? {http} : {}),
        responseBytes: new Uint8Array(observed.bytes), status: observed.status, usage: assessed.usage,
        ...(assessed.ignoredHeaders ? {ignoredHeaders: assessed.ignoredHeaders} : {})});
    }
    if (assessed.fault && !('name' in assessed.fault)) throw new TypeError('Decoded fault requires its declared application mapping');
    return Object.freeze({kind: assessed.kind, admitted: false as const, ...headerObservation, ...(http ? {http} : {}), decoded: assessed.decoded as Exclude<D, ComponentApplicationErrorDecodedXml>,
      responseBytes: new Uint8Array(observed.bytes), status: observed.status, usage: assessed.usage,
      ...(assessed.fault && 'name' in assessed.fault ? {fault: assessed.fault} : {}),
      ...(assessed.ignoredHeaders ? {ignoredHeaders: assessed.ignoredHeaders} : {})});
  } catch (error) {
    if (error instanceof BufferedHttpEntityError) return timedOut ? fail('transport', 'SOAP deadline exceeded') : fail(error.kind, error.rule, 'response');
    if (budget.exhausted()) return fail('resource-limit', 'request-budget');
    if (error instanceof DataOwnershipLimitError) return fail('resource-limit', error.message);
    if (signal?.aborted) return fail('cancelled', 'cooperative-cancellation');
    if (error instanceof DirectSoapSourceError) return fail(error.kind, error.message);
    if (error instanceof Stop) return fail(error.kind, error.rule, error.phase);
    if (error instanceof SchemaLoadingError) return fail(error.category === 'resource-limit' ? 'resource-limit' : error.category === 'invalid-schema' ? 'protocol' : 'unsupported', 'SOAP protocol XML');
    if (error instanceof Error && 'code' in error) {
      if (error.code === 'ERR_BAD_RESPONSE' && error.message.startsWith('maxContentLength size of ')) return fail('resource-limit', 'HTTP response byte limit');
      return fail('transport', error.code === 'ERR_CANCELED' ? 'SOAP deadline exceeded' : 'HTTP exchange failed');
    }
    if (credentialConfigured) return fail('transport', 'runtime security processing failed');
    throw error;
  } finally {
    if (deadline) clearTimeout(deadline);
    signal?.removeEventListener('abort', abort);
    controller?.abort(); agent?.destroy();
  }
}


/** Actual HTTP entity metadata; omission leaves HTTP status and media duties unassessed.
 * @since Unreleased
 */
export interface ObservedSoapResponseMetadata {
  readonly status: number;
  readonly contentType: string;
  readonly contentEncoding?: string;
  /** Actual retrieval URI from an observed HTTP exchange; never an authorization grant. */
  readonly retrievalUri?: string;
  /** Actual single Content-Location field; SOAP 1.2 binding base semantics apply. */
  readonly contentLocation?: string;
}
export type ComponentSoapResponseAssessment = DirectSoapFailure | Readonly<{
  headerValues?: Readonly<Record<string, unknown>>; processedHeaders?: readonly string[];
  kind: 'soap-response' | 'soap-fault'; admitted: false;
  decoded?: ComponentDecodedXml | ComponentRecordDecodedXml;
  fault?: DeclaredSoapFault | ProtocolFaultMetadata;
  ignoredHeaders?: readonly ExpandedName[];
  usage: ResolverUsage;
}> | ComponentHeaderFaultAssessment;
export type ComponentResponseBranchesSoapResponseAssessment = ComponentSoapResponseAssessment | ComponentApplicationErrorSoapResponseAssessment;

/** A complete native application-error outcome from response-only assessment.
 * @since 1.6.0
 */
export interface ComponentApplicationErrorSoapResponseAssessment {
  readonly headerValues?: Readonly<Record<string, unknown>>; readonly processedHeaders?: readonly string[];
  readonly kind: 'application-error'; readonly admitted: false; readonly branch: string;
  readonly decoded: ComponentApplicationErrorDecodedXml;
  readonly ignoredHeaders?: readonly ExpandedName[]; readonly usage: ResolverUsage;
}
type ResponseAssessment<D> = DirectSoapFailure | Readonly<{
  headerValues?: Readonly<Record<string, unknown>>; processedHeaders?: readonly string[];
  kind: 'soap-response' | 'soap-fault'; admitted: false; decoded?: Exclude<D, ComponentApplicationErrorDecodedXml>;
  fault?: DeclaredSoapFault | ProtocolFaultMetadata; ignoredHeaders?: readonly ExpandedName[]; usage: ResolverUsage;
}> | ComponentApplicationErrorSoapResponseAssessment | ComponentHeaderFaultAssessment;
type ResponseControls = Readonly<{signal?: AbortSignal; limits: DirectXmlLimits; uri?: string; responseMetadata?: ObservedSoapResponseMetadata;
  headerMapping?: ComponentValueMapping; headerProcessors?: ComponentHeaderProcessors}>;

/** Assess caller-observed response bytes through the same protocol and native decoder used by real exchanges.
 * @param contract Authenticated selected component operation.
 * @param inputMapping Exact operation input mapping, used only to derive response/fault mappings.
 * @param bytes Actual observed SOAP entity bytes; no request or transport is constructed.
 * @param options XML controls, optional actual HTTP metadata and exact response projection.
 * @returns Native response/fault assessment or semantic failure; HTTP remains unassessed when metadata is absent.
 * @throws TypeError For foreign native handles; RangeError for invalid explicit XML limits.
 * @constraints This response-only helper performs no transport, endpoint authorization or request-value assessment.
 */
export function inspectComponentSoapResponse(contract: DirectOperationContract, inputMapping: unknown, bytes: Uint8Array,
  options: Readonly<{signal?: AbortSignal; limits?: DirectXmlLimits; uri?: string; responseMetadata?: ObservedSoapResponseMetadata;
    headerProcessors?: ComponentHeaderProcessors;
    responseProjection?: ComponentRecordProjection; responseBranches: ComponentResponseBranches}>): ComponentResponseBranchesSoapResponseAssessment;
export function inspectComponentSoapResponse(contract: DirectOperationContract, inputMapping: unknown, bytes: Uint8Array,
  options?: Readonly<{signal?: AbortSignal; limits?: DirectXmlLimits; uri?: string; responseMetadata?: ObservedSoapResponseMetadata;
    headerProcessors?: ComponentHeaderProcessors;
    responseProjection?: ComponentRecordProjection}>): ComponentSoapResponseAssessment;
export function inspectComponentSoapResponse(contract: DirectOperationContract, inputMapping: unknown, bytes: Uint8Array,
  options: Readonly<{signal?: AbortSignal; limits?: DirectXmlLimits; uri?: string; responseMetadata?: ObservedSoapResponseMetadata;
    headerProcessors?: ComponentHeaderProcessors;
    responseProjection?: ComponentRecordProjection; responseBranches?: ComponentResponseBranches}> = {}): ComponentResponseBranchesSoapResponseAssessment {
  const {mapping: input} = inspectComponentValueMapping(inputMapping, contract);
  const {context} = inspectDirectOperation(contract);
  const failure = (kind: DirectSoapFailure['kind'], rule: string): DirectSoapFailure => Object.freeze({kind, rule, phase: 'response', usage: context.budget.usage()});
  if (options.signal?.aborted) return failure('cancelled', 'cooperative-cancellation');
  const limits = {...DIRECT_XML_LIMITS, ...options.limits};
  for (const [key, value] of Object.entries(limits)) {
    if (!['maxBytes', 'maxDepth', 'maxNodes', 'maxText'].includes(key) || !Number.isSafeInteger(value) || value < 1) throw new RangeError('Invalid SOAP XML limit');
  }
  if (options.responseProjection) inspectComponentRecordProjection(options.responseProjection, contract);
  if (options.responseBranches) {
    const owned = inspectComponentResponseBranches(options.responseBranches, contract);
    if (options.responseProjection !== undefined && owned.success !== options.responseProjection) throw new TypeError('Response branches require their exact success projection');
  }
  const output = options.responseBranches ?? options.responseProjection ?? createComponentDirectionalMapping(contract, input, {kind: 'output'}, {signal: options.signal});
  if (!('direction' in output)) return output;
  const faults = new Map<string, ComponentValueMapping | ComponentRecordProjection | ComponentResponseBranches>();
  for (const fault of contract.faults) {
    const mapping = createComponentDirectionalMapping(contract, input, {kind: 'fault', name: fault.name}, {signal: options.signal});
    if (mapping.kind !== 'component-mapping') return mapping;
    faults.set(fault.name, mapping);
  }
  return assessSoapResponse(contract, output, faults, bytes, {component: true, soap11ProtocolFaults: true,
    decode(owner, mapping, observed, controls) {
      if (mapping.kind === 'component-response-branches') return decodeComponentResponseBranchesXml(owner, mapping, observed, {...controls, selectPayload(root) {
        const selected = controls.selectPayload(root);
        if (selected.mapping.kind === 'component-record-projection') throw new TypeError('Response branches require their exact mapping');
        return {payload: selected.payload, mapping: selected.mapping};
      }});
      if (mapping.kind === 'component-record-projection') return decodeComponentRecordXml(owner, mapping, observed, {...controls, selectPayload(root) {
        const selected = controls.selectPayload(root);
        if (selected.mapping.kind === 'component-response-branches') throw new TypeError('Record decoding requires its exact mapping');
        return {payload: selected.payload, mapping: selected.mapping};
      }});
      return decodeComponentXml(owner, mapping, observed, {...controls, selectPayload(root) {
        const selected = controls.selectPayload(root);
        if (selected.mapping.kind !== 'component-mapping') throw new TypeError('Normal component decoding requires its exact mapping');
        return {payload: selected.payload, mapping: selected.mapping};
      }});
    },
  }, {...options, limits, headerMapping: input});
}

/** Shared response episode for offline inspection and actual HTTP exchanges. */
function assessSoapResponse<M extends DirectValueMapping | ComponentValueMapping | ComponentRecordProjection | ComponentResponseBranches,
  D extends DirectDecodedXml | ComponentDecodedXml | ComponentRecordDecodedXml | ComponentApplicationErrorDecodedXml>(
  contract: DirectOperationContract, output: M, faults: ReadonlyMap<string, M>, bytes: Uint8Array,
  profile: Pick<ExchangeProfile<M, D>, 'component' | 'soap11ProtocolFaults' | 'decode'>, options: ResponseControls): ResponseAssessment<D> {
  const {context} = inspectDirectOperation(contract), {budget} = context;
  const signal = options.signal, limits = options.limits;
  const soap12 = profile.component && contract.binding.version === '1.2';
  const SOAP = soap12 ? 'http://www.w3.org/2003/05/soap-envelope' : SOAP11;
  const fail = (kind: DirectSoapFailure['kind'], rule: string, phase?: 'input' | 'response'): DirectSoapFailure =>
    Object.freeze({kind, rule, ...(phase ? {phase} : {}), usage: Object.freeze({...budget.usage()})});
  const check = () => {checkSemanticBudget(budget); if (signal?.aborted) throw new Stop('cancelled', 'cooperative-cancellation');};
  const stop = (kind: DirectSoapFailure['kind'], rule: string): never => {throw new Stop(kind, rule);};
  try {
    check();
    const base = profile.component && contract.binding.style === 'document' && contract.binding.use === 'literal'
      ? observedSoapEntityBase(options.responseMetadata, contract.binding.version, amount => {budget.chargeWork(amount ?? 1); check();}) : undefined;
    if (base !== undefined && typeof base !== 'string') stop(base.kind, base.rule);
    const entityBase = typeof base === 'string' ? base : undefined;
    let headerObservation: {headerValues?: Readonly<Record<string, unknown>>; processedHeaders?: readonly string[]} = {};
    let headerFaults: Readonly<Record<string, unknown>> | undefined;
    const {elements, shape, bodyRoot, soap11Fault, ignoredHeaders, faultAttributeAllowed} = soapProtocolSelection(contract, profile.component, check, stop, entityBase, undefined,
      profile.component && options.headerMapping ? (root, header) => {
        const assessed = assessDeclaredComponentHeaders(contract, options.headerMapping!, root, header, options.headerProcessors, {signal, limits, entityBase});
        if (assessed.kind !== 'assessed-component-headers') return stop(assessed.kind, assessed.rule);
        headerObservation = {...(Object.keys(assessed.values).length ? {headerValues: assessed.values} : {}),
          ...(assessed.processed.length ? {processedHeaders: assessed.processed} : {})};
        if (Object.keys(assessed.faults).length) headerFaults = assessed.faults;
        return assessed.remaining;
      } : undefined);
    let charset: string | undefined;
    const metadata = options.responseMetadata;
    if (metadata) {
    if ((metadata.contentEncoding ?? '') && (metadata.contentEncoding ?? '').toLowerCase() !== 'identity') return fail('unsupported', 'HTTP compression');
    let soap12Charset: string | undefined;
    let validSoap12Media = false;
    if (soap12) {
      try {
        const mime = new MIMEType(metadata.contentType);
        soap12Charset = mime.params.get('charset')?.toLowerCase();
        validSoap12Media = mime.essence === 'application/soap+xml' && (!soap12Charset || ['utf-8', 'utf8', 'utf-16', 'utf-16le', 'utf-16be', 'iso-8859-1', 'us-ascii', 'ascii'].includes(soap12Charset));
      } catch { /* Invalid media types are refused below. */ }
    }
    const media = soap12 ? validSoap12Media ? ['', soap12Charset] : null : /^text\/xml(?:\s*;\s*charset\s*=\s*(?:"(utf-8|utf8|utf-16|utf-16le|utf-16be|iso-8859-1|us-ascii|ascii)"|(utf-8|utf8|utf-16|utf-16le|utf-16be|iso-8859-1|us-ascii|ascii)))?\s*$/i.exec(metadata.contentType);
    if (!media) return fail('protocol', 'SOAP response Content-Type');
    if (metadata.status !== 200 && metadata.status !== 500 && !(soap12 && metadata.status === 400)) return fail('transport', 'SOAP HTTP status');
    // Header charset is a protocol assertion, checked against actual BOM bytes.
    charset = (media[1] ?? media[2])?.toLowerCase();
    if (!profile.component && charset && ['iso-8859-1', 'us-ascii', 'ascii', 'utf8'].includes(charset)) return fail('protocol', 'SOAP response Content-Type');
    const bom = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
    if (!profile.component && charset && charset !== bom && !(charset === 'utf-16' && bom.startsWith('utf-16'))) return fail('protocol', 'SOAP charset disagrees with bytes');

    }
    let faultInfo: DeclaredSoapFault | undefined;
    let protocolFault: ProtocolFaultMetadata | undefined;
    const protocolFaultSignal = new Error('SOAP protocol fault assessed');
    const decodeResponse = () => profile.decode(contract, output, bytes, {signal, limits, uri: options.uri ?? 'urn:typescript-wsdl-client:observed-soap-response',
      ...(profile.component ? {componentResponseEncoding: {charset, baseUri: entityBase}} : {}),
      selectPayload: root => {
        const payload = bodyRoot(root, true);
        if (!same(payload.name, {namespace: SOAP, local: 'Fault'})) {
          if (contract.pattern === 'one-way') stop('protocol', 'one-way-response-body');
          if (options.responseMetadata && options.responseMetadata.status !== 200) stop('protocol', 'HTTP 500 requires SOAP Fault');
          return {payload, mapping: output};
        }
        if (soap12) {
          const children = shape(payload);
          const names = children.map(n => n.name.namespace === SOAP ? n.name.local : '');
          if (!/^Code,Reason(?:,Node)?(?:,Role)?(?:,Detail)?$/.test(names.join(','))) stop('protocol', 'SOAP 1.2 Fault children');
          const scalar = (node: SyntaxElement, language = false): string => {
            check();
            if (elements(node).length || node.attributes.some(a => !faultAttributeAllowed(a) && !(language && a.name.namespace === 'http://www.w3.org/XML/1998/namespace' && a.name.local === 'lang')))
              stop('protocol', 'SOAP 1.2 Fault scalar child');
            return node.children.map(n => n.kind === 'text' ? n.value : '').join('');
          };
          const qname = (node: SyntaxElement): ExpandedName => {
            const lexical = scalar(node);
            try {
              const name = resolveLexicalQName(lexical, node);
              return name;
            } catch (error) {
              if (error instanceof SchemaLoadingError) return stop('protocol', 'SOAP Fault code QName');
              throw error;
            }
          };
          const codes: ExpandedName[] = [];
          let codeNode: SyntaxElement | undefined;
          let codeContainer: SyntaxElement | undefined = children[0]!;
          while (codeContainer) {
            check();
            const nested = shape(codeContainer);
            if (nested.length < 1 || nested.length > 2 || !same(nested[0]!.name, {namespace: SOAP, local: 'Value'})
              || nested[1] && !same(nested[1].name, {namespace: SOAP, local: 'Subcode'})) stop('protocol', 'SOAP 1.2 Fault Code');
            codeNode ??= nested[0]!;
            codes.push(qname(nested[0]!));
            codeContainer = nested[1];
          }
          const code = codes[0]!;
          if (code.namespace !== SOAP || !['VersionMismatch', 'MustUnderstand', 'DataEncodingUnknown', 'Sender', 'Receiver'].includes(code.local))
            stop('protocol', 'SOAP 1.2 Fault code');
          if (options.responseMetadata?.status === 400 && code.local !== 'Sender') stop('protocol', 'HTTP 400 requires SOAP Sender Fault');
          const reasonChildren = shape(children[1]!);
          if (!reasonChildren.length) stop('protocol', 'SOAP 1.2 Fault Reason');
          const reasons = reasonChildren.map(node => {
            check();
            if (!same(node.name, {namespace: SOAP, local: 'Text'})) stop('protocol', 'SOAP 1.2 Fault Reason Text');
            const text = scalar(node, true), lang = syntaxAttribute(node, 'lang', 'http://www.w3.org/XML/1998/namespace');
            if (lang === undefined || !/^[A-Za-z]{1,8}(?:-[A-Za-z0-9]{1,8})*$/.test(lang)) stop('protocol', 'SOAP 1.2 Fault language');
            return {lang: lang!, text};
          });
          const uriField = (local: 'Node' | 'Role'): string | undefined => {
            const node = children.find(n => n.name.local === local);
            if (!node) return undefined;
            const value = scalar(node).trim();
            if (!/^[A-Za-z][A-Za-z0-9+.-]*:[^\s]*$/.test(value)) stop('protocol', 'SOAP 1.2 Fault URI');
            return value;
          };
          const node = uriField('Node'), role = uriField('Role');
          const metadata: Soap12FaultMetadata = {version: '1.2', code, subcodes: codes.slice(1), reasons, string: reasons[0]!.text,
            ...(node === undefined ? {} : {node}), ...(role === undefined ? {} : {role})};
          const detailNode = children.find(n => n.name.local === 'Detail');
          if (detailNode) for (const attribute of detailNode.attributes) {check(); faultAttributeAllowed(attribute);}
          // @see SOAP 1.2 section 5.4.5 permits attributes on Detail; these protocol-wrapper attributes stay in the original bytes.
          if (detailNode?.children.some(n => n.kind === 'text' && /[^\t\r\n ]/.test(n.value))) stop('protocol', 'SOAP 1.2 Fault Detail text');
          const detail = detailNode ? elements(detailNode) : [];
          const matches = contract.faults.filter(f => detail.some(n => same(f.root.element.name, n.name)));
          if (matches.length) {
            if (matches.length !== 1 || detail.length !== 1) stop('protocol', 'ambiguous SOAP Fault detail');
            faultInfo = directDataOwnership(budget).freeze({...metadata, name: matches[0]!.name, codeNode: codeNode!});
            return {payload: detail[0]!, mapping: faults.get(faultInfo.name)!};
          }
          protocolFault = directDataOwnership(budget).freeze(metadata);
          // @constraints Only protocol grammar was assessed; no fabricated application receipt is published.
          throw protocolFaultSignal;
        }
        const {metadata, declared} = soap11Fault(payload, profile.soap11ProtocolFaults === true);
        if (!declared) {
          protocolFault = directDataOwnership(budget).freeze({version: '1.1', ...metadata});
          throw protocolFaultSignal;
        }
        faultInfo = directDataOwnership(budget).freeze({...metadata, name: declared.name, codeNode: declared.codeNode});
        return {payload: declared.payload, mapping: faults.get(declared.name)!};
      }});
    let decoded: D | DirectCodecFailure | undefined;
    try {decoded = decodeResponse();} catch (error) {
      if (error !== protocolFaultSignal) throw error;
    }
    if (headerFaults && decoded === undefined) return Object.freeze({kind: 'soap-header-fault', admitted: false, headerFaults, ...headerObservation,
      ...(ignoredHeaders.length ? {ignoredHeaders: Object.freeze(ignoredHeaders)} : {}), usage: Object.freeze({...budget.usage()})});
    if (protocolFault && decoded === undefined) {
      check();
      return Object.freeze({kind: 'soap-fault', admitted: false, ...headerObservation, fault: protocolFault,
        ...(ignoredHeaders.length ? {ignoredHeaders: Object.freeze(ignoredHeaders)} : {}), usage: Object.freeze({...budget.usage()})});
    }
    if (!decoded) throw new TypeError('Missing decoded SOAP response');
    if (profile.component && contract.binding.style === 'document' && contract.binding.use === 'literal'
      && !('validated' in decoded) && decoded.kind === 'xml-invalid') {
      if (decoded.rule === 'SOAP URI percent escape') return fail('protocol', decoded.rule, 'response');
    }
    if (!('validated' in decoded)) return profile.component ? Object.freeze({...decoded, phase: 'response' as const})
      : Object.freeze({...fail(decoded.kind, decoded.rule), ...(decoded.diagnostic ? {diagnostic: decoded.diagnostic} : {})});
    if (headerFaults) return Object.freeze({kind: 'soap-header-fault', admitted: false, headerFaults, ...headerObservation,
      ...(ignoredHeaders.length ? {ignoredHeaders: Object.freeze(ignoredHeaders)} : {}), usage: Object.freeze({...budget.usage()})});
    check(); check();
    if (decoded.kind === 'component-application-error-decoded') {
      if (faultInfo) throw new TypeError('Protocol fault cannot carry an application-error receipt');
      return Object.freeze({kind: 'application-error', admitted: false, ...headerObservation, decoded: decoded as ComponentApplicationErrorDecodedXml,
        branch: decoded.branch, ...(ignoredHeaders.length ? {ignoredHeaders: Object.freeze(ignoredHeaders)} : {}),
        usage: Object.freeze({...budget.usage()})});
    }
    return Object.freeze({kind: faultInfo ? 'soap-fault' : 'soap-response', admitted: false, ...headerObservation, decoded: decoded as Exclude<D, ComponentApplicationErrorDecodedXml>,
      ...(faultInfo ? {fault: faultInfo} : {}),
      ...(ignoredHeaders.length ? {ignoredHeaders: Object.freeze(ignoredHeaders)} : {}), usage: Object.freeze({...budget.usage()})});
  } catch (error) {
    if (budget.exhausted()) return fail('resource-limit', 'response-budget', 'response');
    if (error instanceof DataOwnershipLimitError) return fail('resource-limit', error.message, 'response');
    if (signal?.aborted) return fail('cancelled', 'cooperative-cancellation', 'response');
    if (error instanceof Stop) return fail(error.kind, error.rule, 'response');
    if (error instanceof SchemaLoadingError) return fail(error.category === 'resource-limit' ? 'resource-limit' : error.category === 'invalid-schema' ? 'protocol' : 'unsupported', 'SOAP protocol XML', 'response');
    throw error;
  }
}

/** Assess the retained SOAP 1.1 Fault subtree with the buffered protocol and native value rules.
 * @param contract Selected document/literal operation.
 * @param inputMapping Exact input mapping used to derive the declared fault mapping.
 * @param envelope Observed Envelope and Body retaining their sole Fault payload. Incrementally assessed headers are omitted.
 * @param check Invocation-owned work and cancellation checkpoint.
 * @param stop Terminates assessment on a protocol or native validation failure.
 * @param signal Optional caller cancellation.
 * @returns Protocol fault metadata and the checked value of any declared detail.
 * @throws Propagates the caller's refusal, cancellation and resource exceptions.
 */
export function assessComponentSoap11Fault(contract: DirectOperationContract, inputMapping: unknown, envelope: SyntaxElement,
  check: () => void, stop: (kind: DirectSoapFailure['kind'], rule: string) => never, signal?: AbortSignal):
  Readonly<{kind: 'soap-fault'; fault: Soap11FaultMetadata & {name?: string}; value?: DirectApplicationValue}> {
  const {context} = inspectDirectOperation(contract);
  const {bodyRoot, soap11Fault} = soapProtocolSelection(contract, true, check, stop);
  const {metadata, declared} = soap11Fault(bodyRoot(envelope, true), true);
  const fault = {version: '1.1' as const, ...metadata};
  if (!declared) return {kind: 'soap-fault', fault};
  const mapping = createComponentDirectionalMapping(contract, inputMapping, {kind: 'fault', name: declared.name}, {signal});
  if (mapping.kind !== 'component-mapping') return stop(mapping.kind, mapping.rule);
  if ('parts' in mapping.root) throw new TypeError('Document fault mapping required');
  const structural = matchDirectProjection(context, mapping.root.element, declared.payload, {signal});
  if (structural.kind !== 'projection-match') return stop(structural.kind, structural.rule);
  const validated = assessProjectionScalars(context, structural, {signal}, mapping);
  if (validated.kind !== 'projection-value') return stop(validated.kind, validated.rule);
  return {kind: 'soap-fault', fault: {...fault, name: declared.name}, value: validated.value};
}

/** Select protocol-owned nodes without relabeling observed XML or granting value authority. */
function soapProtocolSelection(contract: DirectOperationContract, component: boolean, check: () => void,
  stop: (kind: DirectSoapFailure['kind'], rule: string) => never, entityBase?: string,
  outgoingSecurity?: Readonly<{headers: boolean; signedBody: boolean}>,
  incomingHeader?: (root: SyntaxElement, header: SyntaxElement) => SyntaxElement) {
  const soap12 = component && contract.binding.version === '1.2';
  const SOAP = soap12 ? 'http://www.w3.org/2003/05/soap-envelope' : SOAP11;
  const rpc = contract.binding.style === 'rpc';
  const receiver = component && !rpc && contract.binding.use === 'literal';
  const receiverBudget = inspectDirectOperation(contract).context.budget;
  const receiverCheck = (amount = 1) => {receiverBudget.chargeWork(amount); check();};
  let incomingReceiver = false;
  const faultAttributeAllowed = (attribute: SyntaxElement['attributes'][number]): boolean => {
    if (!incomingReceiver || attribute.name.namespace !== SOAP) return false;
    if (ignoredSoapProcessingAttribute(attribute.name.local, contract.binding.version)) return true;
    if (attribute.name.local === 'encodingStyle') {
      if (soap12) stop('protocol', 'SOAP 1.2 encodingStyle placement');
      if (/[^\t\r\n ]/.test(attribute.value)) stop('unsupported', 'SOAP 1.1 response encodingStyle');
      return true;
    }
    return stop('unsupported', 'unknown SOAP Fault attribute');
  };
    const elements = (node: SyntaxElement): SyntaxElement[] => {
     check();
      return node.children.filter((child): child is SyntaxElement => child.kind === 'element');
    };

    const shape = (node: SyntaxElement, encodedScope = false): SyntaxElement[] => {
      const children = elements(node);
      if (node.attributes.some(a => !faultAttributeAllowed(a) && !(!incomingReceiver && outgoingSecurity?.signedBody && node.name.namespace === SOAP && node.name.local === 'Body'
        && ['', 'http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-utility-1.0.xsd'].includes(a.name.namespace) && a.name.local === 'Id') && !(encodedScope && a.name.namespace === SOAP && a.name.local === 'encodingStyle'
        && a.value === 'http://schemas.xmlsoap.org/soap/encoding/')) || node.children.some(n => n.kind === 'text' && /[^\t\r\n ]/.test(n.value))) stop('protocol', 'SOAP protocol attributes or text');
      return children;
    };
    const ignoredHeaders: ExpandedName[] = [];
    const bodyRoot = (root: SyntaxElement, incoming = false): SyntaxElement => {
      incomingReceiver = incoming && receiver;
      if (!same(root.name, {namespace: SOAP, local: 'Envelope'})) stop('protocol', `SOAP ${contract.binding.version} Envelope required`);
      const wrapperShape = (node: SyntaxElement) => {
        if (!incomingReceiver) return shape(node, rpc);
        const refusal = assessReceiverWrapper(node, contract.binding.version, receiverCheck);
        if (refusal) stop(refusal.kind, refusal.rule);
        if (node.children.some(n => n.kind === 'text' && /[^\t\r\n ]/.test(n.value))) stop('protocol', 'SOAP protocol text');
        return elements(node);
      };
      const children = wrapperShape(root);
      if (children[0]?.name.namespace === SOAP && children[0].name.local === 'Header') {
        if (component && incoming) {
          const assessedHeader = incomingHeader ? incomingHeader(root, children[0]) : children[0];
          const assessed = assessComponentSoapHeader(assessedHeader, incomingReceiver ? receiverCheck : check, contract.binding.version, incomingReceiver ? [root] : undefined, entityBase);
          if (assessed.kind !== 'ignored-optional-headers') stop(assessed.kind, assessed.rule);
          else for (const name of assessed.headers) {check(); ignoredHeaders.push(name);}
        } else if (!(component && !incoming && outgoingSecurity?.headers) && shape(children[0]).length) stop('unsupported', 'incoming SOAP headers');
        children.shift();
      }
      if (children.length !== 1 || !same(children[0]!.name, {namespace: SOAP, local: 'Body'})) stop('protocol', 'one SOAP Body required');
      const bodyNode = children[0]!;
      const body = wrapperShape(bodyNode);
      if (rpc && !body.some(n => same(n.name, {namespace: SOAP, local: 'Fault'}))) return children[0]!;
      if (body.length !== 1) stop('protocol', 'one SOAP Body payload required');
      if (incomingReceiver && !soap12) {
        // @constraints Header encoding scope never flows into Body; a reset overrides only its own ancestry.
        let encoding = '';
        for (const node of [root, bodyNode, body[0]!]) {
          check();
          const style = syntaxAttribute(node, 'encodingStyle', SOAP);
          if (style !== undefined) encoding = style;
        }
        if (/[^\t\r\n ]/.test(encoding)) stop('unsupported', 'SOAP 1.1 response encodingStyle');
      }
      return body[0]!;
    };

  function soap11Fault(payload: SyntaxElement, allowProtocolFault: boolean): {
    metadata: Omit<Soap11FaultMetadata, 'version'>;
    declared?: {name: string; codeNode: SyntaxElement; payload: SyntaxElement};
  } {
    const children = shape(payload);
    const names = children.map(node => node.name.namespace === '' ? node.name.local : '');
    const hasDetail = names.at(-1) === 'detail';
    if (!/^faultcode,faultstring(?:,faultactor)?(?:,detail)?$/.test(names.join(',')) || !hasDetail && !allowProtocolFault)
      return stop('protocol', 'SOAP Fault children');
    const text = (node: SyntaxElement) => {
      if (node.attributes.some(attribute => !faultAttributeAllowed(attribute) && !(node.name.local === 'faultstring'
        && attribute.name.namespace === 'http://www.w3.org/XML/1998/namespace' && attribute.name.local === 'lang')) || elements(node).length)
        return stop('protocol', 'SOAP Fault scalar child');
      return node.children.map(child => child.kind === 'text' ? child.value : '').join('');
    };
    const codeNode = children[0]!;
    let code: ExpandedName;
    try {code = resolveLexicalQName(text(codeNode), codeNode);}
    catch (error) {
      if (error instanceof SchemaLoadingError) return stop('protocol', 'SOAP Fault code QName');
      throw error;
    }
    if (!code.namespace) return stop('protocol', 'SOAP Fault code namespace required');
    const string = text(children[1]!);
    const actor = names[2] === 'faultactor' ? text(children[2]!) : undefined;
    const metadata = {code, string, ...(actor === undefined ? {} : {actor})};
    const detail = hasDetail ? shape(children.at(-1)!) : [];
    if (!allowProtocolFault && detail.length !== 1) return stop('protocol', 'one declared SOAP Fault detail required');
    const matches = contract.faults.filter(fault => detail.some(node => same(fault.root.element.name, node.name)));
    if (!matches.length && allowProtocolFault) return {metadata};
    if (detail.length !== 1 || matches.length !== 1) return stop('protocol', 'unknown or ambiguous SOAP Fault detail');
    return {metadata, declared: {name: matches[0]!.name, codeNode, payload: detail[0]!}};
  }

  return {elements, shape, bodyRoot, soap11Fault, ignoredHeaders, faultAttributeAllowed};
}

/** Resolve the WSDL address from the selected component service, port and SOAP version. */
export function selectedComponentSoapAddress(contract: DirectOperationContract, options: Pick<ComponentSoapOptions, 'service' | 'port'>): string | undefined {
  const {source} = inspectDirectOperation(contract);
  const services = source.documents.flatMap(document => syntaxElements(document.root, WSDL_NAMESPACE, 'service').filter(node =>
    syntaxAttribute(document.root, 'targetNamespace') === options.service?.namespace && syntaxAttribute(node, 'name') === options.service?.local));
  const ports = services.flatMap(service => syntaxElements(service, WSDL_NAMESPACE, 'port').filter(port => syntaxAttribute(port, 'name') === options.port));
  const namespace = contract.binding.version === '1.2' ? 'http://schemas.xmlsoap.org/wsdl/soap12/' : 'http://schemas.xmlsoap.org/wsdl/soap/';
  const addresses = ports.flatMap(port => syntaxElements(port, namespace, 'address'));
  if (services.length === 1 && ports.length === 1 && addresses.length === 1) return syntaxAttribute(addresses[0]!, 'location');
  return undefined;
}
