# Checked gateway reference

Generation offers legacy, the default, and opt-in checked components. Start with [Try Opt-in Checked Generation](checked-generation.md) for an installed trial and feedback instructions. This reference describes configuration, shipped direct-runtime compatibility and coverage boundaries.

## Cloudflare Workers target

Select `--gateway-target cloudflare-workers` on a checked `pipeline`, or on both standalone `gateway` and `app` commands. Fastify is the default. The pipeline API accepts `gateway.target` and the standalone checked gateway and app APIs accept `target`. Give each host its own output directories.

```bash
npx wsdl-tsc pipeline --model checked-components-v1 --gateway-target cloudflare-workers \
  --wsdl-source service.wsdl --client-dir .generated/worker/client \
  --gateway-dir .generated/worker/gateway --openapi-file .generated/worker/openapi.json \
  --gateway-version-prefix v1 --gateway-service-name weather --init-app --app-dir .generated/worker
cd .generated/worker
npm install
npm run typecheck
npm run build
npm run dev
```

`build` produces a local Wrangler deployment bundle. `dev` serves the Worker locally. Edit `worker-settings.json` for Wrangler configuration. To override the selected WSDL address during development, set `SOAP_ENDPOINT` in the app's `.dev.vars`. The scaffold reads that binding per request. Use `GET /openapi.json` to see the generated POST routes.

Set `vars.SOAP_UPSTREAM` in `worker-settings.json` to a checked upstream configuration such as `{"profile":"bearer","tokenEnv":"EXCHANGE_TOKEN"}`. Store the bearer value in the Worker secret named `EXCHANGE_TOKEN`. Set `SOAP_HEADER_VALUES` to a JSON object keyed by the exact declaration IDs in the generated client's `RequestHeaders` type. The value for each ID uses that header's generated JSON shape.

Both bindings accept a Wrangler JSON variable or a secret containing JSON text. For example, the SOAP 1.2 fixture's `SOAP_HEADER_VALUES` secret has the following shape.

```json
{"[\"input\",\"urn:workers:exchange\",\"SecuredInput\",\"session\",null]":"example-session"}
```

Use the generated app's `.dev.vars` for local secrets. After running `npm run config`, set deployed secrets with `npx wrangler secret put EXCHANGE_TOKEN --config .checked-wrangler.json` and `npx wrangler secret put SOAP_HEADER_VALUES --config .checked-wrangler.json`. Credentials apply to the selected upstream service. The gateway sends each declared SOAP header only on operations that use it.

Each build reads the generated source inventory and includes its WSDL/XSD snapshots, operation capsules and OpenAPI as data modules. The Worker reads those bytes from `/bundle` and checks their ownership and digests. The Node generator compiles the JSON validators ahead of time. The scaffold pins the Wrangler compatibility date and the Axios Node adapter used by the checked SOAP transport.

The Worker buffers incoming JSON under the deployment's request and memory limits. The Fastify host uses Fastify's default request size limit of 1 MiB. Set `bodyLimit` in bytes in the file selected by `CHECKED_GATEWAY_CONFIG` or pass it to `buildServer` to choose a different Fastify limit.

Use `--app-host` and `--app-port` on `pipeline --init-app`, or `--host` and `--port` on `app`, to set Wrangler's local development address. Omitted values use Wrangler's defaults. Add custom module rules to `worker-settings.json` to bundle additional application files alongside the checked inventory. The optional Fastify test scaffold requires the Fastify target.

New scaffolds derive the Wrangler deployment name from the selected WSDL service's namespace and local name, port, and REST base path. Gateways with the same identity get the same name across checkouts. Set `name` in `worker-settings.json` to deploy multiple instances of the same gateway or keep an existing deployment name. Ordinary regeneration preserves that file.

### Buffered SOAP deadlines and byte limits

Set `vars.SOAP_BUFFERED_OPTIONS` in `worker-settings.json` to apply an application deadline or byte limit to buffered SOAP operations. The binding accepts a JSON object or JSON text. For an existing scaffold, update its installed `@techspokes/typescript-wsdl-client` runtime to v1.17.1 or later. Regenerate the gateway routes and update the generated `worker.ts` together before rebuilding.

```json
{"timeoutMs": 15000, "limits": {"maxBytes": 8388608}}
```

Set either field independently. `timeoutMs` is a whole number of milliseconds from `0` to `2147483647`. A value of `0` disables the application deadline. `limits.maxBytes` is a positive safe integer. It sets an inclusive byte limit on the encoded SOAP request, the upstream response on the wire, and its body after decompression. A deployment `maxBytes` takes precedence over a custom host's byte limit and retains the host's other XML limits.

These controls apply to buffered HTTP(S) calls and native mTLS. Invalid settings return a checked configuration error before dispatch. Configure streamed operations through `SOAP_STREAM_OPTIONS`.

### Outbound mutual TLS

To present a client certificate to the SOAP service, upload the certificate and key to Cloudflare and add the returned certificate ID to the generated app's `worker-settings.json`. Use the binding name `SOAP_MTLS`. For a named Wrangler environment, add the same declaration under that environment with its own certificate ID. [Cloudflare mTLS binding setup](https://developers.cloudflare.com/workers/runtime-apis/bindings/mtls/)

```json
{
  "mtls_certificates": [
    {"binding": "SOAP_MTLS", "certificate_id": "<your-certificate-id>"}
  ]
}
```

Rebuild the Worker after changing the declaration. The resulting Worker uses the binding for every checked SOAP call to the selected HTTPS endpoint. Cloudflare holds the private key. A WSDL policy that requires a client certificate refuses dispatch when mTLS is disabled. A build with mTLS enabled returns a configuration error if its binding is missing. To upgrade an existing customized app, merge the newly generated `worker.ts` and `build-worker-config.ts` into the app and update the installed runtime.

The certificate transport requests identity encoding so the checked decoder can inspect the original response bytes. A compressed upstream response is refused. For SOAP 1.2 it also refuses a comma in `Content-Location` because Fetch combines repeated fields and the checked decoder requires an unambiguous base URI.

### Packed-package comparison with Fastify

`npm run verify:workers -- --checked-only` installs the tarball outside the checkout and calls both generated hosts over loopback. A separate SOAP origin checks requests. The SOAP 1.1 fixtures exercise imports, three operations, declared faults, nested repeated records with attributes, explicit nil values and application errors inside HTTP 200 responses. The SOAP 1.2 fixture checks the envelope, action media parameter and declared header on the wire.

| Scenario | Checked Fastify | Checked Worker in local workerd |
| --- | --- | --- |
| SOAP 1.2 success or SOAP fault over HTTP or trusted HTTPS | JSON `200` or fault `502` | Same body, status and selected upstream status |
| One-way HTTP `202` acknowledgement | Empty body maps to empty `202`, nonempty body to protocol `502` | Same |
| Malformed SOAP XML over upstream HTTP 200 | Checked JSON `502` | Same body, status and upstream headers |
| Untrusted certificate or HTTPS to a plain HTTP listener | Checked JSON transport `502` | Same body and status, zero origin HTTP requests |
| Required SOAP header and bearer credential over HTTPS | Configured host sends both and returns `200` | Generated Worker sends both from bindings and returns the same JSON |
| WSDL requires a client certificate and the origin verifies it | PEM client profile authenticates, SOAP success maps to `200` and SOAP fault to `502` | Native certificate transport presents the expected certificate and returns matching responses |

The packed test configures local workerd with a native network binding and a test TLS keypair. The origin enforces client authentication and checks the peer fingerprint on each SOAP request. Omitting server trust or the client keypair prevents an HTTP request from reaching the origin. To exercise a Cloudflare-managed certificate during Wrangler development, use a remote binding. Production private CA connectivity requires separate qualification. [Cloudflare local binding support](https://developers.cloudflare.com/workers/local-development/bindings-per-env/#local-development)

The generated Worker rejects a missing required SOAP header with `400`. A bearer profile whose named secret is missing produces `502` before dispatch. When the declared header is present and the auth profile is omitted or the bearer value is wrong, the SOAP origin returns `401` and the gateway returns `502`.

The Worker refuses the Node agent profiles `client-ssl`, `client-ssl-pfx` and `ntlm` before dispatch. Worker NTLM remains experimental.

### Streaming and isolate memory

Select operations with `streams` in the checked configuration. The Workers target supports `ndjson` for credential-free SOAP 1.1 document/literal operations over HTTP(S). Fastify also supports `json-array`. The legacy `--stream-config` applies only to legacy generation. [Configure checked streaming](checked-streaming.md)

The Worker uses native Fetch and the same incremental checked decoder as Fastify. It requests identity encoding from the SOAP origin. It validates each record before emitting its NDJSON line and pulls more SOAP bytes as the caller consumes the response. A SOAP fault before the first record returns the usual JSON error. A later fault or incomplete exchange aborts the NDJSON body.

Set `SOAP_ENDPOINT` to the exact SOAP URL for the Worker deployment. The optional JSON variable `SOAP_STREAM_OPTIONS` accepts `timeoutMs` and `limits` for streamed operations. Set an upstream inactivity timeout when a stalled exchange needs a bound even if the runtime delays disconnect notification.

```json
{
  "timeoutMs": 5000,
  "limits": {"maxRecordBytes": 262144, "maxRetainedBytes": 524288}
}
```

The Worker holds a bounded input chunk, the XML being validated, and the record being serialized. Size limits for your largest record and incomplete XML token. Concurrent requests share the isolate's 128 MB memory. Non-streamed operations still buffer their upstream responses. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/#memory) · [Streams API](https://developers.cloudflare.com/workers/runtime-apis/streams/)

The packed checked comparison pauses a reader, verifies that SOAP production slows, and samples each host's JavaScript heap and backing storage. The samples cover one stream at a time and may miss peaks or memory outside the JavaScript engine. [Verification commands](testing.md#running-tests)

## Component service generation

### Selected upstream HTTP response headers

Generated component clients accept `soap.httpResponseHeaders`, an optional array of explicit HTTP field names. Omit it to preserve existing results; `[]` requests status only. Names normalize to lowercase, deduplicate and sort before I/O; wildcards, invalid names, accessors and selections over 16 entries refuse before dispatch.

When a complete response is captured, results may include `http: {status, headers}`, where each selected field maps to a frozen array of strings. The observation and its map are frozen invocation-owned copies, separate from the XML-derived value and the existing success/fault `status`. A transport-coalesced string stays one value, including commas; original wire repetition is not reconstructed. Missing fields are absent.

HTTP observation survives later SOAP response refusals, application errors and faults without admitting their bodies. For example, a plain-text HTTP 429 still refuses as `protocol` with rule `SOAP response Content-Type`, while `http.status` is 429. Source, artifact, input and option denials before I/O have no observation. TLS/socket errors, incomplete responses and termination before complete capture have none; cancellation or timeout after capture may retain it. `ignoredHeaders` continues to mean SOAP XML header blocks.

The fixed projection limits are 16 selection entries, 128 ASCII bytes per field name, 8 values per field, 1024 UTF-8 bytes per value and 8192 aggregate UTF-8 bytes for exposed names and values. Malformed, control-containing or over-bound fields are omitted whole, without truncation. Aggregate overflow produces an empty map with the observed status. These limits bound retained observation after transport parsing; transport parser limits and caller-owned SOAP body/resource policy remain unchanged. Observation omission never changes native SOAP admission.

Gateway publication requires a separate generation opt-in in the existing `--checked-config` file:

```json
{"httpResponseHeaders":["X-RateLimit-Limit","X-RateLimit-Remaining","X-RateLimit-Window"]}
```

The API equivalent is `checkedComponents: {httpResponseHeaders: [...]}`. Each generated route pins that selection for its own call, independently of extra client-only observation. Merely enabling client capture publishes nothing. An explicit empty gateway selection publishes only status; omission preserves current gateway output.

Opted-in routes default to `x-wsdl-tsc-upstream-status` as a decimal string and `x-wsdl-tsc-upstream-header-<normalized-name>` with captured values joined by comma and space. OpenAPI documents these optional string headers on responses that may follow upstream execution, including one-way 202 responses. Existing request-response bodies and status codes remain unchanged: upstream 429 normally remains downstream 502 with informational upstream status 429. No headers are emitted without a complete observation.

Configure full downstream identities in the same checked configuration:

```json
{
  "httpResponseHeaders": ["X-RateLimit-Limit", "X-RateLimit-Remaining"],
  "httpResponseHeaderNames": {"x-ratelimit-limit": "RateLimit-Limit"},
  "httpResponseStatusHeaderName": "X-Provider-Status"
}
```

This emits `ratelimit-limit`, the unchanged fallback `x-wsdl-tsc-upstream-header-x-ratelimit-remaining`, and `x-provider-status`. Names are case-insensitive lowercase HTTP identities; configured letter case is not a wire spelling guarantee. Client `result.http.headers` retains normalized upstream keys. Values retain transport coalescing and comma-and-space serialization, not raw wire repetition.

Naming requires explicit `httpResponseHeaders`, including `[]` for status-only aliases. A mapping has at most sixteen own string data properties in a nonproxy plain or null-prototype object. Accessors, symbols, wildcard sources, duplicate normalized source keys and mappings for unselected fields refuse. Each explicit destination must be an ASCII HTTP field name of 1 to 128 bytes. Existing prefixed defaults retain their legal prefix-plus-source extent, including a 128-byte upstream source name. The entire final set, including status and fallback names, must be collision-free before artifact writes or HTTP dispatch.

Explicit destinations cannot begin with `content-`, `access-control-`, `cross-origin-`, `sec-`, `proxy-` or `x-forwarded-`. They also cannot use these exact identities:

```text
connection keep-alive te trailer transfer-encoding upgrade host forwarded
date server location refresh authorization authentication-info www-authenticate
cookie set-cookie set-cookie2 cache-control expires age vary etag last-modified
clear-site-data strict-transport-security permissions-policy feature-policy
referrer-policy report-to reporting-endpoints origin-agent-cluster alt-svc
accept-ch critical-ch nel x-frame-options x-content-type-options
x-xss-protection x-permitted-cross-domain-policies
```

This finite policy keeps framing, representation, authentication, cookies, redirects, caching and browser controls with the gateway host. Ordinary informational names such as `RateLimit`, `RateLimit-Limit` and `Retry-After` remain available. It is not a promise to enumerate future browser policy fields, and there is no bypass option. Header identities are separate from dependency-reserved XML declaration names; own data dictionaries preserve legal configured keys without changing source-bootstrap refusals. Fields unavailable from the transport's parsed header object remain absent.

Select only metadata appropriate for your application; there is no implicit sensitive-header preset. Unselected cookies, authorization and private headers never enter the projection. Rate interpretation, scheduling, budgets, backoff and retries remain consumer responsibilities; this option does not retry business operations or activate streaming. Regenerate matched clients and gateways to adopt the option; runtime V1-V5 handshakes, capsules, source fingerprints, frozen direct-preview behavior and legacy defaults remain unchanged.

### One-way operations

Checked WSDL 1.1 input-only document/literal operations support SOAP 1.1 and SOAP 1.2 HTTP(S) bindings. The authenticated abstract operation and binding must both contain one supported element-based input and no output or application faults. Contradictory patterns, output-first operations, notification, solicit-response and RPC one-way operations refuse. An unnamed one-way input defaults to its operation name; any explicit binding input name must match the resolved abstract name.

One-way clients use `checkedComponentRuntimeV6` for SOAP 1.1 or `checkedComponentRuntimeV7` for SOAP 1.2, with their own capsule scopes and injection protocols. Existing V1-V5, direct-preview and legacy contracts remain unchanged. Mixed checked services retain per-operation binding composition, including ordinary and V4/V5 branch-enabled operations. Response projections and application-error configuration refuse only when targeting an operation without output; valid associations on other operations remain available.

| Completed upstream outcome | Client result | Gateway result |
|---|---|---|
| 200, 202 or 204 with zero entity bytes | `soap-acknowledgement` | Empty HTTP 202 |
| 200, 202 or 204 with nonempty entity | `protocol` / `one-way-response-body` | Existing refusal JSON, 502 |
| SOAP 1.1 500 with valid protocol fault | Value-less `soap-fault` | Existing fault JSON, 502 |
| SOAP 1.2 400/500 with valid protocol fault | Value-less `soap-fault` | Existing fault JSON, 502 |
| Other status or empty fault-status response | `transport` / `SOAP HTTP status` | Existing refusal JSON, 502 |
| Invalid fault media, encoding, XML or protocol | Existing native refusal | Existing refusal JSON, 502 |

Acknowledgement waits for the complete bounded HTTP exchange. Empty 202 is the common standards-aligned path; empty 200/204 are explicit interoperability allowances. Whitespace, a BOM and an empty SOAP envelope are nonempty entities and refuse on acknowledgement statuses. No SOAP Content-Type is required for zero bytes, and supplied media does not admit a body. Nonidentity compression still refuses before these outcomes; HTTP framing/parser and body limits remain authoritative.

An acknowledgement has `kind: 'soap-acknowledgement'`, `admitted: false`, actual upstream `status`, owned empty `responseBytes`, `usage` and optional immutable `http`. It has no `value`, `decoded`, `fault`, `branch` or output-validation receipt. Transport acceptance does not prove business processing. The gateway emits no JSON body, JSON Content-Type, body schema, Location or polling contract. Optional observation headers report actual upstream status independently of downstream 202/502.

Fault candidates retain version-specific media/encoding agreement, XML, envelope, mandatory-header and protocol-fault assessment. Unassessed protocol detail stays only in bounded original fault bytes; no application value is invented. Unexpected application bodies refuse. Input failures before I/O remain 400, incompatible artifacts or missing authority 500, cancellation 499 and other upstream failures 502. Existing TLS, endpoint/source authority, timeout, cancellation and cleanup controls remain effective, with no default deadline, retry, queue or background worker. Response-only inspection explicitly refuses an absent application output.

### Service and binding selection

SOAP 1.2 document/literal operations use the selected binding's envelope namespace and `application/soap+xml` action parameter. Select service, port and binding through the existing checked configuration when multiple ports are available; a SOAP version flag is unnecessary. SOAP 1.2 artifacts have their own compatibility scope, so regenerate matched clients, capsules and gateways together. Existing SOAP 1.1 and direct-runtime artifacts retain their contracts.

Generated SOAP 1.2 clients use the additive `checkedComponentRuntimeV2` package-root binding with protocol `checked-component-soap12-runtime-v1`. Existing SOAP 1.1 clients keep `checkedComponentRuntimeV1` and `checked-component-runtime-v2`, including their TypeScript injection contract. The older binding refuses SOAP 1.2 artifacts before SOAP dispatch.

Regenerated SOAP 1.1 clients use `checkedComponentRuntimeV3` and `checked-component-soap11-runtime-v1`. Valid SOAP 1.1 faults without declared application detail retain protocol metadata and original response bytes without inventing a typed value. Declared application detail still requires native validation; mixed or ambiguous declared detail refuses. Gateways expose protocol faults as HTTP 502 without a `value` member. Existing V1/V2 injection contracts remain available; see [ADR-005](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/docs/decisions/005-checked-protocol-fault-compatibility.md).

SOAP 1.2 faults retain code, nested subcodes, language-tagged reasons and optional Node/Role metadata. Declared application detail uses the existing native mapping and gateway fault validation. A valid protocol fault without declared application detail carries fault metadata without a typed application value; the client retains original response bytes. Gateways return HTTP 502 for upstream faults, including SOAP Sender faults received on HTTP 400. SOAP 1.2 protocol rules follow [the messaging framework](https://www.w3.org/TR/soap12-part1/#soapfault) and [HTTP binding](https://www.w3.org/TR/soap12-part2/#soapinhttp).

SOAP 1.2 header processing uses the default ultimate receiver and exact next/ultimateReceiver roles. Unknown mandatory blocks targeted at this receiver refuse; none-role, other-role and optional blocks remain unprocessed. The `mustUnderstand` and `relay` attributes accept XML Schema Boolean lexical forms after XML whitespace collapse. See the [incoming receiver profile](#incoming-documentliteral-receiver) for URI/base and wrapper limits.

The additive `checked-components-v1` mode uses the same command family and native owners for qualified structured operations, imported schema snapshots, attributes, recursive records, simple content and ordered values. It preserves the shipped direct runtime and legacy defaults. Source, mapping, artifact and transport checks remain authoritative; unsupported schema or security features refuse rather than disappearing from a successful service claim. This is a qualified component fragment, not universal XSD, streaming or provider acceptance.

The [bounded SOAP 1.1 RPC/encoded profile](supported-patterns.md#checked-soap-11-rpc-string-profile) adds source-owned scalar and flat Boolean record parts without document element roots. Component responses use the [checked response encoding profile](#checked-response-encoding). See the [NOAA qualification](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/docs/noaa-ndfd-qualification.md) for native restrictions, opaque string/reference results and separate owned-server/live evidence limits.

### Checked response encoding

Buffered checked component SOAP 1.1 `text/xml` and SOAP 1.2 `application/soap+xml` responses, including faults and offline response inspection, share this encoding profile. All present HTTP charset, XML declaration and BOM assertions must agree under the label rules below. This deliberately stricter compatibility policy refuses contradictions instead of applying [RFC 7303 section 3](https://www.rfc-editor.org/rfc/rfc7303.html#section-3) precedence; precedence reconsideration remains #462.

| Bytes | HTTP charset and XML declaration labels, when present | BOM |
|---|---|---|
| UTF-8 | `UTF-8`, `UTF8` | Optional |
| Seven-bit ASCII | `US-ASCII`, `ASCII` | Absent |
| Exact Latin1 | `ISO-8859-1` | Absent |
| UTF-16 little endian | `UTF-16LE` | Optional compatibility allowance |
| UTF-16 big endian | `UTF-16BE` | Optional compatibility allowance |
| UTF-16 with BOM-selected byte order | `UTF-16` or matching explicit endian label | Required for generic `UTF-16` |

Labels are case insensitive. BOM-less UTF-16LE/BE requires an explicit byte-order label in the HTTP charset, the XML declaration, or both; declaration-only selection uses [XML initial-byte recognition](https://www.w3.org/TR/xml/#sec-guessing) solely to read and verify that declaration. Unlabelled UTF-16 is refused, and any generic `UTF-16` assertion requires a BOM. The explicit LE/BE labels canonically use no BOM in RFC 7303; matching BOM-marked explicit labels remain accepted for compatibility with existing checked responses.

Absent assertions default to UTF-8. Invalid bytes never trigger guessing or replacement: ASCII rejects every byte above `0x7f`, Latin1 preserves C1 byte/code-point identity, and UTF-16 rejects odd lengths and unpaired surrogates. ASCII XML character references such as `&#xE9;` may still produce U+00E9 because references are XML syntax, not encoded high bytes.

[XML 1.0](https://www.w3.org/TR/xml/#charencoding) requires UTF-8/UTF-16 support and malformed encoding failure; this bounded profile adds selected optional labels, not a complete charset catalogue. [RFC 3902](https://www.rfc-editor.org/rfc/rfc3902.html#section-2) defines SOAP 1.2 media semantics. Unknown charsets, contradictory byte order and illegal or truncated XML refuse before native validated values are returned; schema, scalar, mapping, fault, byte-limit and cancellation checks remain authoritative.

Original response bytes are retained. Outgoing UTF-8, frozen `checkedDirectRuntimeV1` and legacy behavior retain their existing contracts. Empty one-way acknowledgements remain bodyless; encoded nonempty success-status entities remain failures. Metadata authority is described below; broader charset and precedence policy remain #462 work.

### Buffered transport and runtime credentials

Configured HTTP(S) endpoints may include queries. Authorization sees the complete URL, including query ordering and escaped spelling, and redirects remain disabled. HTTP `gzip`, `deflate` and `br` responses have separate inclusive wire and expanded byte limits. Native XML consumes the expanded entity; `responseBytes` retains the original compressed bytes. Cancellation awaits the decoder and transport cleanup. Nonempty one-way success-status entities refuse before decompression, including compressed empty XML representations.

Checked runtime `soap.upstream` and generated host `upstream` use the existing upstream security configuration schema. Environment references are resolved at invocation; source/capsule data never supplies credentials. `wsdlHeaders` and `wsdlHeaderEnv` remain metadata-only maps and are not sent to the SOAP endpoint. Endpoint headers use `requestHeaders` and `requestHeaderEnv`; transport-owned headers cannot be overridden.

| Runtime profile | Implemented buffered behavior | Qualification |
|---|---|---|
| `basic`, `bearer` | Existing HTTP authorization builders | Owned HTTP and verified TLS |
| `client-ssl`, `client-ssl-pfx` | PEM or PFX credentials on the owned verified HTTPS agent | Mutual TLS and wrong-trust refusal |
| `ws-security-username-token` | PasswordText or PasswordDigest, nonce and timestamps | Independent digest and selected actor/role observation |
| `x509` | Existing final Body and timestamp signing | Independent signature verification and tamper refusal |
| `ntlm` | Existing challenge-response builder, at most three attempts on one owned agent | Independent NTLMv2 proof and retry refusal |
| `custom` | Requires consumer implementation | No generic protocol capability |

Transport policy client certificates and timestamps are enforced by actual execution. HTTP authentication composes with required transport-policy timestamps. UsernameToken actor configuration becomes SOAP 1.2 role before emission. These outbound capabilities do not authenticate incoming WS-Security, implement encryption, replay protection, policy alternatives or arbitrary combined message-security profiles. Unknown targeted mandatory security blocks still refuse.

### Declared literal SOAP headers

Selected document/literal global-element header parts use native schema, scalar and ordered mappings. Generated `RequestHeaders`, `ResponseHeaders` and `HeaderFaults` retain exact direction, message and part identities. Supply outgoing values in `soap.headerValues` by the generated declaration ID; missing or invalid required values cause zero dispatch. Type-part/encoded headers retain their explicit profile refusal.

Incoming `soap.headerProcessors` is a programmatic map keyed by the exact pinned declaration ID. Each synchronous callback receives the validated native header value and declaration context, and returns `true` only after implementing that header's processing. A QName match or schema validity alone never acknowledges a mandatory block. False, exceptions, promises and absent mandatory processors refuse. Header routing and unknown mandatory blocks are checked before callbacks.

Calls without header processors retain the previous runtime return contract. Processor-capable calls include the explicit header-fault outcome, including one-way error responses. Existing runtime versions and older generated injection signatures remain supported; public credential data types do not require Node or SOAP implementation declarations in type-only consumers.

Acknowledged declarations appear in `processedHeaders`; native observations appear in `headerValues`. A validated declared header fault yields `kind: 'soap-header-fault'` and `headerFaults`, with no application body value. Body and SOAP Fault grammar/native validation still complete before that outcome. Generated gateways map it to HTTP 502 with an explicit header-fault rule. JSON host configuration cannot install processing callbacks; use `buildServer()` for implemented processing semantics.

### Metadata encoding and private bootstrap

Original metadata uses the encoding-label table above, with the same deliberate agreement policy for HTTP charset, XML declaration and BOM. Actual acquired HTTP Content-Type is retained separately from original bytes and SHA-256 digests. Explicit physical snapshot `sourceResources[].contentType` supplies independent reconstruction context; capsules compare that context and never grant it. Generated source manifests retain the context through relocation, including companion and branch roots. Unknown, malformed, duplicate or contradictory assertions refuse.

Native source qualification owns the complete graph and every import identity before bootstrap. The SOAP dependency receives a private fixed transport descriptor, while native `_xml` owns the selected body and action. Legal source names such as `constructor` and supported cyclic metadata graphs therefore never enter dependency object maps. Original bytes, aliases, containment and graph conflicts remain authoritative. Source corrections explicitly label their effective UTF-8 snapshots and preserve the original inputs and evidence.

### Incoming document/literal receiver

Incoming checked component SOAP 1.1/1.2 document/literal responses admit foreign namespace-qualified attributes on Envelope, Header and Body, including XML context attributes. Namespace declarations supply parser context; default namespaces do not qualify unprefixed attributes. Unqualified wrapper attributes still refuse: SOAP 1.1 Header/Body refusal is a selected-profile limitation, not a universal SOAP grammar rule. Accepted extension attributes confer no application or security semantics. Outgoing checks, bounded RPC, frozen direct clients, runtime versions and legacy defaults retain their contracts.

Only immediate qualified Header blocks control routing. SOAP 1.1 targets this receiver when actor is absent or exactly `http://schemas.xmlsoap.org/soap/actor/next`; other supported absolute actor URIs remain unassumed. SOAP 1.2 targets this receiver when role is absent or exactly the standard next/ultimateReceiver identifier; none and other resolved roles remain unassumed. An unknown mandatory targeted block is terminal `unsupported`, even when the Body is a declared or protocol Fault. Ignored blocks remain unprocessed, untrusted and without a forwarding guarantee; relay never waives mandatory processing.

| Incoming case | SOAP 1.1 outcome | SOAP 1.2 outcome |
|---|---|---|
| Foreign qualified attribute on each wrapper | Native body/fault validation | Native body/fault validation |
| Unqualified Header/Body attribute | Unsupported profile | Protocol failure |
| Unknown mandatory block with absent target or exact next | Unsupported header | Unsupported header |
| Unknown mandatory block with another absolute target | Unprocessed | Unprocessed |
| Mandatory exact ultimateReceiver / none | Ordinary unassumed absolute actors | Unsupported header / unprocessed |
| Padded numeric mustUnderstand | Unsupported lexical profile | Collapsed boolean |
| Relative target without explicit usable base | Unsupported actor profile | response-base-unavailable |
| Wrapper encodingStyle inherited by Body | Unsupported unless reset empty | Protocol placement error |

SOAP 1.1 `mustUnderstand` accepts exact `0`/`1`; XML-whitespace-padded numerics are an unsupported lexical profile, while word booleans and other values are invalid. SOAP 1.2 `mustUnderstand`/`relay` accept `true`, `false`, `0`, `1` after XML whitespace collapse. NBSP is significant and invalid in booleans. Foreign, unqualified and nested lookalikes never activate SOAP processing. Protocol-owned Fault structure/scalars ignore only version-selected processing attributes; application payload/detail validation remains native.

Absolute ASCII actor/role identifiers retain their spelling, percent escapes, host case and explicit ports. Reserved identities require exact comparison. Relative, empty or padded SOAP 1.1 actors retain their unsupported profile. SOAP 1.2 roles collapse XML whitespace, then escape supported anyURI Unicode and remaining spaces to UTF-8 URI references. XML Base preserves its own significant whitespace before escaping. Malformed references and percent escapes fail protocol/syntax validation.

Relative or empty SOAP 1.2 roles require an actual usable hierarchical base. Live responses retain the dispatched retrieval URL; SOAP 1.2 Content-Location resolves against it before inherited raw XML Base overrides. Duplicate Content-Location refuses. Offline response metadata can describe an actual observed `retrievalUri` and `contentLocation`; a capture path, WSDL address or synthetic diagnostic URN grants no base. Missing context returns `response-base-unavailable`. Legal unresolved relative XML Base can recover at a later absolute override, including supported generic URI authorities. Base resolution never grants endpoint permission or initiates retrieval.

SOAP 1.2 `encodingStyle` on wrappers and structural Fault nodes is a placement error; other reserved wrapper attributes conservatively return `unsupported` reserved-wrapper-profile. SOAP 1.1 wrapper actor/mustUnderstand attributes are ignored for routing. SOAP 1.1 encoding styles inherit through the consumed Body ancestry, with empty reset semantics; an effective unsupported claim refuses instead of enabling an encoded decoder. Unprocessed optional/untargeted header encoding claims need no codec and do not flow into Body. Wrapper order, one Body and payload, XML whitespace, Fault grammar, native scalar/order constraints and declared detail checks remain enforced.

The [receiver evidence row](supported-patterns.md#checked-soap-envelope-receiver) covers ordinary responses, application branches, declared/protocol faults and real one-way faults. Public offline inspection still requires application output and refuses one-way inspection. Original bytes, source/artifact/endpoint denials, verified TLS, capacities, cancellation and awaited cleanup remain authoritative. Typed headers and authentication follow their explicit bounded contracts above; intermediaries and wider bindings retain separate owners.

### Service planning

For a supported local WSDL or HTTP(S) root URL with one service/port/binding candidate, omit `--checked-config`. The planner selects all operations of that binding and derives supported mappings through the existing native owners. Local sources default to their containing directory; remote sources authorize their same-origin declared dependency graph. Canonical containment, redirect permission checks and native qualification still apply.

```bash
npx wsdl-tsc pipeline --model checked-components-v1 --wsdl-source source.wsdl --client-dir .generated/service/client --openapi-file .generated/service/openapi.json --gateway-dir .generated/service/gateway --gateway-version-prefix v1 --gateway-service-name service --init-app --app-dir .generated/service --test-dir .generated/service/test --checked-report .generated/planning.json --checked-draft resolution.json
```

Partial configuration may supply `service`, `port`, `selectors` or permissions. Checked infers missing unambiguous facts. Multiple candidates require a choice, including unsupported bindings. Conflicting choices refuse. By default, explicit `selectors` request a subset under whole-source qualification. Reports retain the complete discovered inventory and mark other operations unselected and unassessed.

### Closed operation qualification

Set `"qualificationScope": "closed-operation-v1"` in the existing checked configuration when your integration needs a closed document/literal request-response operation from a broader source graph. Supply the same service, binding and operation selection when the WSDL presents choices. The loader resolves the complete source and its authorized snapshots. Native validation then follows the selected body, header and fault declarations, including inherited dependencies, and applies the binding's existing policy checks. Use original source files for this scope.

The closed scope refuses when a selected declaration depends on an open wildcard, substitution, contextual values, or an unresolved source obligation. Generated payload validation applies the proved declaration types and refuses dynamic type overrides. The plan's `sourceLegality` continues to describe the whole schema. `correspondence` and `mapping` describe the selected scope. A plan can be ready for the selected scope while reporting the complete source as disproved.

Regenerate the matched client, OpenAPI and gateway together when changing scope. The generated operation capsule pins every resource and the resolution graph. Runtime reconstructs the scoped proof from the independently authorized physical snapshots before dispatch. The full graph remains in the source snapshots, with the existing origin and file-root controls. Source corrections, companion record projections and application-error branches use the whole-source profiles.

Each operation retains its own client and capsule; the service index and gateway compose them without merging service/binding identities. `basePath` can separate services on a shared host. If omitted, it defaults to the supplied version/service route prefix. Paths append the exact, URI-encoded operation name.

### Scoped lax wildcards

Set `"qualificationScope": "lax-wildcard-operation-v1"` for a SOAP 1.2 document/literal request-response operation that uses supported `processContents="lax"` wildcards. This scope covers disjoint wildcard grammars, lax attribute wildcards, and a single trailing lax element wildcard after a sequence of distinct named elements. Before the wildcard, the sequence can include inherited fields and optional singletons when its final named element is required. Pass the original source snapshots and the usual binding and endpoint permissions.

Native validation checks a known wildcard declaration and its dependencies against the original graph before accepting its value. An unqualified known declaration causes refusal. Unknown elements retain their lexical content, expanded names and namespace context in the ordered `$content` form.

On the unknown element matched directly by a lax wildcard, a globally declared application attribute can carry an atomic XSD string or a supported restriction of it. Its declaration is qualified against the pinned graph and its lexical value is validated in both directions. The attribute keeps its expanded name and lexical string in `$attributes`, alongside unknown attributes. Declared descendants and their declared attributes, other declared attribute types on opaque elements, and schema-instance assertions in opaque content cause refusal.

The capsule identifies the qualification scope and pins the complete source graph. Regenerate the matched artifacts when selecting this scope. Default qualification still reports whole-source legality, and `closed-operation-v1` retains its wildcard refusal. [Installed ONVIF Media qualification](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/docs/onvif-media-qualification.md)

### Application groups and configured names

Add `{"applicationGroups":{}}` to the existing `--checked-config` file, or set `checkedComponents: {applicationGroups: {}}` through the package-root API. This opts the generated contract into [source-derived groups](concepts.md#choice-groups-and-named-alternatives); leaving the option absent preserves existing component output and the frozen direct/legacy contracts.

For a reconstructible source choice between `(A:int,B:string)` and `(C:boolean,D:string)`, a repeated group accepts `{"$choice":[{"A":7,"B":"card"},{"C":true,"D":"bank"}]}`. A singleton takes one alternative object; optional groups can be omitted. Repeated sequences use arrays under `$sequence`, and nested, independent and recursive definitions retain their own source rules.

First generate defaults and copy the opaque `target` tokens from the client's `inventory.json`, under `applicationGroups.targets`. Each entry reports role, source owner/site, defaults and resolved names; the returned checked inventory exposes the same data. Then regenerate with this fragment inside the existing configuration:

```json
{
  "applicationGroups": {
    "names": [
      {"target":"<choice-site token>","propertyName":"$payment","typeName":"PaymentMethod"},
      {"target":"<first alternative token>","typeName":"CardPayment"},
      {"target":"<second alternative token>","typeName":"BankPayment"}
    ]
  }
}
```

The configured contract accepts only `$payment`; `$choice`, simultaneous spellings and payload-supplied configuration fail. Renaming the union does not rename alternatives. Defaults/configuration resolve once per authenticated definition; TypeScript, named OpenAPI components, HTTP validation and native forward/inverse mapping share that description across requests, success responses and declared faults.

Targets survive physical relocation, unrelated global declaration reorder and alias changes. Relevant particle edits require generating defaults again and copying new tokens; stale or unknown targets, invalid names, duplicate targets and scoped collisions refuse before artifacts are written. Targets and inventory confer no source or runtime authority; generated capsules reconstruct the presentation from authorized source and reject incompatible contracts.

The inventory's `applicationGroups.records` classifies each record as grouped, compact or retained-ordered with its reason. Empty-capable bodies, zero-width history and ambiguous partitions retain typed ordered values and ADR-003 normalization; `(N{1,2})*` cannot claim recoverable group boundaries for three `N` children. Optional repeated nonempty groups accept `[]` and normalize to omission without input mutation.

Mixed/open/keyed records keep their existing owner, and same-record overlapping alphabets retain the native refusal; this slice does not add a general ambiguity matcher or a combined mixed/group grammar.

### Nil values

Checked component generation represents a present nil element as `{"$nil":true}`, with its existing source-mapped attribute properties. Required attributes remain required: a nillable element with required string `id` uses `{"$nil":true,"id":"7"}`. Optional attributes retain their scalar encodings, including empty strings and qualified attribute identities derived from the source.

Omit an optional element to express absence. Empty non-nil content retains its ordinary representation; nil items occupy their own array positions, while a nil wrapper contains no items. Plain `null`, false/string nil markers, unknown metadata and all content fields on nil objects are rejected without coercion or field removal.

The native matcher checks nillability, no character/element content on nil, declared/required attributes and scalar/fixed constraints. Optional attribute defaults/fixed values are assessed explicitly even on nil; element defaults apply only to empty non-nil content, and an element fixed value prohibits nil. Generated TypeScript and closed HTTP schemas describe the same nil alternatives; native checks retain XML-only duties.

The [nil fixture](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/test/conformance/fixtures/assessment/nil.wsdl), [codec controls](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/test/unit/direct-projection-nil.test.ts) and [installed gateway qualification](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/test/helpers/checkedGatewayInstalledProcess.ts) cover independently expected requests, responses and fault details through serialized HTTP JSON and an owned SOAP 1.1 service. This extends the existing qualified component domain; contextual scalar families and assessed dynamic types retain their existing capability refusals and owners. Legacy and shipped `checkedDirectRuntimeV1` contracts are unchanged.

### Mixed, namespaced and open values

Qualified component mappings use the [selected keyed contract](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/docs/mapping-contract.md#selected-keyed-mapping-contract) for newly supported mixed and open content. Mixed records always have ordered `$content`, including empty and text-only instances. Entries contain one text `$value` or one child name; recursive children follow their own source-selected mapping.

```json
{"id":"7","$content":[{"$value":"Hello "},{"b":"world"},{"$value":"!"}]}
```

Adjacent text coalesces and empty text disappears; significant spaces, nesting and element order survive. Ordinary fixed records and already accepted ordered descendants retain their existing shapes. A same-name namespace choice needs `$namespace`; source-fixed positions derive identity and reject redundant holders. Metadata around a scalar retains its complete existing encoding under `$value`.

Unambiguous peer attributes stay peers. Attribute/child collisions use `$attributes` one-name entries, deriving fixed qualified identities from the source. Open or ambiguous identities use an unqualified scalar or a qualified `{"$namespace":"urn:attributes","$value":"lexical"}` holder. Duplicate expanded identities, duplicate channels and undeclared fields fail without mutation.

Strict wildcards require declarations and validation; lax validates available declarations and otherwise preserves unassessed data; skip preserves unassessed data. Unassessed elements always have `$namespace` and `$content`, with lexical attributes in `$attributes`. Raw xsi:type/xsi:nil remain lexical there, including unfamiliar values; assessed nil still uses `$nil`. Known invalid values and missing required children never become opaque success. Payload hints and namespace URIs acquire no schemas.

`$namespaces` records effective bindings at a source-selected retained-context boundary, then local deltas on known intermediates and open descendants. Default bindings, resets, rebinding and sibling isolation survive fresh encoding. `$namespace` identifies a node independently of the default binding. Protected scopes cannot be rebound to satisfy encoding; impossible default/identity combinations and missing attribute prefixes fail. Original prefix spelling, bytes and arbitrary extracted-subtree portability are outside the guarantee.

Generated TypeScript, OpenAPI and runtime schemas describe the actual fields and useful structural constraints; wildcard schemas can be structural supersets narrowed by native owners. Serialized success and fault values preserve all accepted metadata. The [production fixture](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/test/conformance/fixtures/assessment/keyed.wsdl), [namespace conformance](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/test/conformance/keyed-values.test.ts), [native controls](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/test/unit/direct-projection-keyed.test.ts) and installed gateway qualification cover fresh hand JSON and independent SOAP expectations. General group/naming, contextual scalar families, assessed dynamic types, wider source/protocol families and streaming remain separate work.

### URL intake and endpoint intent

Use the same command above with `--wsdl-source https://provider.example/service.wsdl`. Declared WSDL imports and XSD imports/includes are acquired recursively; users supply no resource records or selectors. Relative references resolve against the actual final referring URI. Query strings remain distinct, shared resources are pinned once, and authorized HTTP redirect aliases are saved without rewriting original bytes. Cycles retain discovery identity; unsupported native or SOAP bootstrap graphs refuse during preparation.

For a declared second origin, the reusable project decision is `{"sourceOrigins":["https://schemas.example"]}` in `--checked-config`. During URL acquisition a nonempty list adds to the supplied root origin; explicit `sourceOrigins: []` denies all HTTP metadata. Outside-root local inputs still require explicit `fileRoots`. Neither document references nor redirects permit remote-to-file transitions. Namespace names are never guessed as download locations. Missing locations use the existing draft/recovery workflow, and HTTP 401/403 identify metadata access failure rather than invalid schema.

Generation copies original bytes and writes digest/provenance inventory plus generated runtime source records. `sourceUri` preserves a remote logical root; optional resource `canonicalUri` preserves a retrieval alias. Physical files remain independently authorized by `fileRoots`; logical origins remain independently permitted by `sourceOrigins`. An explicit `sourceResources` set, including an empty set, is closed and never acquires missing metadata. Runtime calls read physical snapshots and never download metadata. Every new generation invocation reacquires remote inputs; saved reports are not a cache or grant of authority.

The component client and gateway use the selected WSDL service/port address when an operation is invoked. A runtime `endpoint` overrides that address. An omitted `allowEndpoint` client callback or `allowedEndpoints` gateway list permits that selected/configured destination; an explicit callback or list restricts it, and `allowedEndpoints: []` denies every call. An override cannot widen an explicit restriction. Destinations cannot come from HTTP request payloads, and SOAP redirects remain disabled. TLS, source policy, binding/action, typed input, response/fault and artifact checks remain mandatory.

Previously, ordinary setup authored `sourceResources`, selectors, `endpoint` and a duplicate `allowedEndpoints` entry. Now supported URL intake needs only WSDL/model/output options, plus one `sourceOrigins` decision for each additional origin; ordinary runtime configuration uses generated source records and the selected address. Optional overrides and restrictions remain explicit. Generation, startup and scaffold tests make no business SOAP calls.

This component injection change uses `checked-component-runtime-v2`; regenerate clients, capsules, gateways and server scaffolds together when upgrading. The exported binding name remains `checkedComponentRuntimeV1` for existing imports, and existing explicit endpoint callbacks remain valid after regeneration. Consumer server/config/test files retain skip/force ownership rules; use existing force options deliberately to refresh those scaffolds. The v1.1.5 direct runtime protocol and legacy defaults are unchanged.

### Consumer-owned source corrections

Set `sourceCorrectionsFile` in checked generation configuration to apply a versioned JSON correction file to the project's outer and companion sources. Paths follow the existing generation convention: resolve them from the invocation working directory. Corrections are generation inputs; do not put them in HTTP request bodies or runtime endpoint configuration.

Maintain upstream snapshots unchanged and keep the correction file under version control. The correction file pins the complete original resource set by logical URI and digest. Refreshing upstream metadata requires regenerating and reviewing the correction draft. Scoped targets identify original declarations and particles, not generated TypeScript names. All edits resolve against the original inventory before application.

The bounded operations change particle occurrence bounds, narrow element wildcard namespaces, insert a typed element into an existing sequence, or change an authored element or attribute type reference. Insertions require an existing named type or global element reference. Corrections do not define new types, rewrite imports, or change incoming SOAP XML. Use replacement snapshots for unsupported restructuring or sources that cannot construct a canonical inventory.

The correction document has `version: 1`, `resources: [{uri, digest}]`, and `corrections`. Retain every original resource pin supplied by the tool. A target is `{id, uri, digest}` copied from the inventory or draft; do not replace it with a generated DTO name. Complete unresolved draft values before passing the file to generation.

| Correction kind | Required settings |
| --- | --- |
| `set-occurs` | `target`, `min`, and `max`; bounds are canonical decimal strings, with `"unbounded"` also permitted for `max` |
| `set-wildcard-namespaces` | `target` and `namespaces`; use explicit namespace strings and `""` for the no-namespace case; the original `processContents` is preserved |
| `insert-element` | Sequence `target`, `position`, and `element`; position is `"append"` or `{kind: "before" or "after", target: originalChildTarget}` |
| `set-declared-type` | Declaration `target`, original `expectedType`, and replacement `type`, both as `{namespace, local}` |

For a local inserted declaration, `element` contains `{kind: "declaration", name, type: {namespace, local}, min, max}`. The type must be a built-in XSD type or an existing named type. A global element reference instead uses `{kind: "reference", target: globalElementTarget, min, max}`. For example, a reviewed new scalar can use `type: {namespace: "http://www.w3.org/2001/XMLSchema", local: "string"}`; selecting that type is a contract decision, not an inference from one text value. Local declarations follow the containing schema's element-form rules.

Inserting a no-namespace type or reference beneath a nonempty default namespace currently refuses rather than changing QName meaning. Use a replacement snapshot for that case. Two insertions at the same original source position also refuse; choose distinct original anchors or supply a replacement snapshot for a larger restructuring.

Making metadata optional can make a following unrestricted wildcard ambiguous. Review both declarations: an explicit payload namespace constraint may be necessary to preserve native XSD 1.0 qualification. Narrowing changes the accepted contract, so confirm every intended payload namespace rather than copying the wrapper namespace by assumption.

Effective metadata is freshly parsed and checked before generation. Native decoding, SOAP bootstrap, generated types, OpenAPI, and runtime source reconstruction use those same effective bytes. Generated provenance distinguishes upstream and effective digests; successful validation establishes conformance to the consumer's effective contract, not upstream approval. Runtime needs the generated effective snapshots, not the correction file or upstream network access. Regenerate clients, contracts and gateways together after changes, and refresh source-derived presentation targets when necessary.

One generated project retains one effective byte sequence per logical URI. Shared declarations change for all their uses in that project. Conflicting URI contents and interpretation-specific edits to shared chameleon declarations refuse; separate replacement snapshots are required for those cases. This feature does not extend checked multi-service composition or legacy generation.

#### Changing an existing declared type

Use `set-declared-type` for an existing authored element or attribute `@type`. Obtain the original declaration selector and `declaredType` through [trusted correction targets](#trusted-original-correction-targets), then copy `declaredType` into `expectedType`. Keep every original resource pin; an effective datatype or ordinal path alone does not establish an original target.

```json
{
  "kind": "set-declared-type",
  "target": {"id": "ORIGINAL_DECLARATION_ID", "uri": "ORIGINAL_RESOURCE_URI", "digest": "ORIGINAL_SHA256"},
  "expectedType": {"namespace": "http://www.w3.org/2001/XMLSchema", "local": "anyURI"},
  "type": {"namespace": "http://www.w3.org/2001/XMLSchema", "local": "string"}
}
```

The original type guard compares expanded names resolved in the declaration's schema context. Replacements may select XML Schema builtins or existing named types from the declaration's authorized source universe. A foreign named type also requires an existing import in the declaring schema; another companion or including schema cannot lend its type declarations or import permissions. Namespace prefixes are emitted deterministically without changing expanded names.

Inline anonymous types, implicit types, `ref` uses, new definitions and new imports refuse. Attribute replacements require simple types. Missing or stale selectors, mismatched old types, conflicting edits and ambiguous shared chameleon interpretations also refuse; pins are never refreshed automatically.

Changing `anyURI` to `string` admits raw text and escaped embed content while removing the URI guarantee. Changing `dateTime` to `string` also admits nonsense. An existing constrained string type may check a timestamp layout while still accepting impossible calendar dates; it does not prove calendar validity or normalize timezones.

Every use of the selected shared declaration adopts its new type in that project. Independent source universes with colliding names keep their own declarations. Original source and response bytes remain unchanged; regenerate and qualify matching client, native/runtime, capsule and OpenAPI artifacts against the new effective bytes before adoption.

### Offline response inspection

Use `inspect-response` with a local WSDL, closed snapshot configuration, one configured operation and a saved SOAP response. The inspector buffers the capture in memory and accepts captures and XML text values above 1 MiB. Programmatic callers can supply `limits.maxBytes` and `limits.maxText`. It does not acquire missing remote metadata, dispatch SOAP, or read credentials. Create the output directory first; existing report or draft files are not overwritten.

```bash
npx wsdl-tsc inspect-response --wsdl-source ./sources/service.wsdl --checked-config ./checked.json --operation Fetch --response-file ./captures/fetch.xml --report .generated/inspection.json --corrections-draft .generated/corrections-draft.json
```

XML-only inspection leaves HTTP status and media checks unassessed. To assess an actual full response, add `--response-metadata ./captures/fetch-metadata.json` containing `status`, `contentType`, and optional `contentEncoding`. Do not invent metadata for a capture that did not retain it.

Reports separate wrapper and companion assessment. A valid inner payload cannot rescue an invalid wrapper. Reports omit decoded values and raw XML. Correction drafts provide pinned targets and existing values, but leave type, occurrence and namespace decisions unresolved until a developer reviews and completes them. Drafts may be unavailable when source loading or target inventory construction fails.

Drafts retain exact logical source URIs, which can include local filesystem paths, because those identities are needed to apply corrections. The CLI writes them only to the explicitly requested draft file. Programmatic callers must select `includeCorrectionDraft: true` to receive those additional local identities; ordinary diagnostic reports use resource labels.

Exit codes are 0 for conformance within the reported scope, 1 for mismatch/refusal, and 2 for invocation/file errors. A conforming SOAP fault remains identified as a fault. The package-root `inspectCheckedResponse` API accepts the same checked choices, a full operation selector, response bytes, optional actual response metadata, cancellation and XML limits; it returns diagnostic data without writing files.

### Scoped payload diagnostics

Native element and attribute failures can include an optional `diagnostic` object in inspection reports, direct runtime failures and newly generated gateway error responses. `checked-payload-diagnostic-v1` identifies the source universe and resource with opaque hashes, retains the effective source digest, and identifies the declared field, owning declaration and effective datatype when established by the native owner. A scalar diagnostic also identifies its builtin datatype.

`location` uses schema-established expanded names and one-based occurrence indexes. An unknown child or wrapper is represented by `[unknown-field]` under the nearest known parent; its caller-controlled name is omitted. Diagnostics contain no XML values, source URI, absolute local path, raw exception or native handle.

Names and locations are bounded, and `truncated: true` indicates shortened diagnostic metadata. An occurrence above 100000 is displayed as `[>100000]`; omitted ancestor information is marked `[truncated]`. Neither marker is an exact original location or a correction selector.

This metadata is additive: the inspection report remains `checked-response-inspection-v1`, existing runtime bindings retain their versions, and consumers must continue branching on the existing failure `kind` and `rule`. Existing generated gateways keep their previous envelope until regenerated; regenerate the matching client, gateway and OpenAPI artifacts to obtain the documented optional `diagnostic`. HTTP status and native strict validation remain unchanged; a missing diagnostic never makes a failure acceptable.

### Trusted original correction targets

Pass `includeCorrectionTargets: true` to the public `inspectCheckedResponse()` API only for trusted local authoring. The optional `correctionTargets` array associates each descriptor with its zero-based `diagnostic` index. An available descriptor includes `target: {id, uri, digest}` for the original element or attribute declaration and its original expanded `declaredType` when named. Use that type as the explicit `expectedType` guard when authoring a declared-type correction.

```typescript
import {inspectCheckedResponse} from '@techspokes/typescript-wsdl-client';
import type {CheckedComponentOptions} from '@techspokes/typescript-wsdl-client';
declare const source: string;
declare const selector: {portType: {namespace: string; local: string}; binding: {namespace: string; local: string}; operation: string};
declare const responseBytes: Uint8Array;
declare const checkedComponents: Partial<CheckedComponentOptions>;
const report = await inspectCheckedResponse(source, {
  selector,
  responseBytes,
  checkedComponents,
  includeCorrectionTargets: true,
});
const available = report.correctionTargets?.filter(item => item.kind === 'available');
```

These descriptors intentionally contain original source locators and must stay out of public HTTP responses and logs. Default inspection reports and generated gateway diagnostics do not include them. Requesting `includeCorrectionDraft` is a separate authoring operation.

Original target recovery uses native declaration ownership and retained edit-span correspondence when a recipe already exists. It never treats an effective ordinal path as an original target. A descriptor with `kind: 'unavailable'` states a reason, including absent native declaration evidence, an ambiguous original context, a newly inserted declaration without an original, or correspondence that cannot be established after encoding-declaration rewriting. Do not infer a selector or silently refresh pins from that result.

### Planning and missing-schema recovery

`--checked-report` writes versioned `checked-component-plan-v1` JSON on native success or refusal. Human refusals identify the native reason, stage, dimension, affected full operation identities and configuration pointer. Source legality, correspondence, mapping/artifact readiness and runtime remain separate dimensions. Unsupported or inconclusive qualification does not establish invalid vendor schemas. Loading interruptions retain discovered counts plus explicit incomplete inventory; independent operation refusals are collected before generation writes project artifacts.

For an unresolved locationless import, `--checked-draft` writes the known selection/permission configuration with `namespaceLocations: [{"namespace":"the-imported-namespace","location":"REQUIRED_SCHEMA_LOCATION"}]`. Replace that one value with an authorized schema path, then rerun the same pipeline with `--checked-config resolution.json`. Empty values and the unresolved placeholder refuse before source reads. Paths in generation configuration resolve from the invocation working directory. The user supplies missing source information, not a replacement type graph.

Report and draft files use exclusive creation by default. `--force-checked-files` explicitly permits replacing those requested files; it is independent of scaffold `--force-init` and test `--force-test`. A draft is written only when a missing-schema resolution is available. Planning does not create a misleading partial project on semantic refusal. Filesystem write failures after emission starts remain operational failures; output is not claimed to be atomic.

The package-root API shares that preparation:

```typescript
import {planCheckedComponents, runGenerationPipeline} from '@techspokes/typescript-wsdl-client';

const report = await planCheckedComponents('/authorized/source.wsdl');
console.log(report.ready, report.blockers);
await runGenerationPipeline({
  model: 'checked-components-v1', wsdl: '/authorized/source.wsdl',
  clientOutDir: '.generated/service/client', openapi: {outFile: '.generated/service/openapi.json'},
  gateway: {outDir: '.generated/service/gateway', versionSlug: 'v1', serviceSlug: 'service'},
  app: {appDir: '.generated/service'}, test: {testDir: '.generated/service/test'},
});
```

`planCheckedComponents` accepts the same partial component choices as `runGenerationPipeline.checkedComponents`. `CheckedPlanningError.report` exposes refusals from generation. `formatCheckedComponentPlan` formats human diagnostics, and `writeCheckedPlanningFile(path, data, force)` writes explicit report/draft data with ownership protection. Reports use opaque resource labels, digests and XML declaration positions; they omit source bytes and transport error details. The editable resolution configuration necessarily retains supplied filesystem permissions.

Saved reports and copied plans grant no authority. Every separate invocation reloads authorized sources and reruns native qualification, selection, mapping and compatibility checks. Planning never dispatches SOAP, and generation readiness leaves runtime restrictions, credentials and provider acceptance unassessed. The old `checked-assessment-v1` and direct-preview scope are unchanged.

### Explicit component configuration

For the installed Forecast example below, a component configuration is:

```json
{
  "selectors": [{
    "portType": {"namespace": "urn:checked:forecast", "local": "ForecastPortType"},
    "binding": {"namespace": "urn:checked:forecast", "local": "ForecastBinding"},
    "operation": "GetForecast"
  }],
  "service": {"namespace": "urn:checked:forecast", "local": "ForecastService"},
  "port": "ForecastPort",
  "fileRoots": ["/absolute/path/to/tooling/node_modules/@techspokes/typescript-wsdl-client/docs/examples"],
  "sourceResources": [],
  "sourceOrigins": [],
  "basePath": "/api/v1/forecast"
}
```

Save it as `component-generation.json`, then use the same explicit outputs:

```bash
npx wsdl-tsc pipeline --model checked-components-v1 --checked-config component-generation.json --wsdl-source node_modules/@techspokes/typescript-wsdl-client/docs/examples/checked-forecast.wsdl --client-dir .generated/forecast/client --openapi-file .generated/forecast/openapi.json --gateway-dir .generated/forecast/gateway --gateway-version-prefix v1 --gateway-service-name forecast --init-app --app-dir .generated/forecast --test-dir .generated/forecast/test
```

Local dependencies are discovered under authorized roots; callers need not author snapshot bookkeeping. With explicit `sourceResources`, each entry has an original logical `uri` and an independently authorized physical snapshot `file`; the supplied snapshot set remains closed. HTTP metadata origins must be listed in `sourceOrigins` even though bytes are read from files. Missing snapshots refuse without network fallback. Optional `namespaceLocations` entries have `namespace` and `location` for imports without `schemaLocation`; explicit locations in source take precedence. Generation paths resolve from the invocation directory. Original source bytes are copied without modification and their provenance is recorded in `client/source-resources.json`.

Install, typecheck, test, build and start using the trial guide. Generated `client/source-resources.json` uses `checked-source-resources-v2`: it retains the resource inventory and source/capsule defaults relative to its client-directory owner. Ordinary startup needs no authored graph configuration. The optional runtime JSON file contains endpoint, destination restrictions, host, port and trust choices; paths resolve relative to that file. Programmatic hosts can call `buildServer()` or pass equivalent overrides.

Complete explicit source configurations remain advanced inputs, including older hosts that use them. An explicit `localSource`, `sourceUri`, `namespaceLocations`, `recordSources`, `branchSources` or `capsuleFiles` requires `localSource`, `fileRoots`, `sourceResources` and `sourceOrigins` together; incomplete combinations refuse. Omitted restrictions preserve generated decisions, while explicit empty origins, snapshots, libraries and endpoint lists retain denial semantics. Generated defaults resolve canonically within their owner and verify snapshot digests; native physical-source and artifact checks still run independently on invocation. Runtime metadata stays offline. Cross-volume source layouts remain outside this scaffold.

The component transport applies optional endpoint restrictions and requires verified HTTPS when required by source policy. An optional CA file does not disable verification. Runtime client credentials, timestamps and declared literal headers follow the bounded contracts above; required WS-Addressing, supporting-token policy and unimplemented security assertions still refuse. Scalar facets, ordered particle languages and strict wildcard membership remain native supplemental checks, so OpenAPI marks JSON shape completeness false. `admitted:false` remains the full-profile marker. Generated scaffold tests are separate from independently specified HTTP/SOAP wire and provider/business evidence.

For [SOAP 1.1 response headers](https://www.w3.org/TR/2000/NOTE-SOAP-20000508/), qualified optional or other-actor blocks may remain unprocessed. Unknown mandatory blocks targeted at the default receiver or exact next actor refuse; malformed values and unqualified blocks fail. The [incoming document/literal receiver](#incoming-documentliteral-receiver) defines the selected actor, wrapper and encoding scope without adding security semantics or outgoing headers.

The copied-source scaffold records authorized HTTP redirect aliases for offline reconstruction. Local symlink aliases still refuse before emission; native loading authorization alone does not establish a relocatable local tree. Directory names beginning with two dots are ordinary names, not parent segments.

### Explicit schema metadata and companion records

`standardLibraries: ["w3c-xsd10-schema-element-2004-v1"]` explicitly supplies the dated XSD 1.0 global `xs:schema` declaration. The declaring schema must still import its namespace. A reference to this element requires an actual schema element in the response; it supplies neither a default payload nor a companion service's record declarations. Runtime callers must independently permit the same library.

For a qualified schema-metadata-plus-strict-wildcard response, `recordProjections` can explicitly select a separate source contract for the payload. Each entry supplies the outer operation's full `selector`, physical companion `source`, companion `recordSelector` and the existing `scope: "records-with-declared-wrapper-scope"`. Native mappings derive the payload path, wrapper exclusions and a unique repeated complex-record path. If several paths exist, supply `recordPath` explicitly; the planner identifies the missing choice. No source or companion is discovered automatically.

The complete older form remains supported. Instead of the concise `scope`/optional `recordPath`, supply a closed `spec`:

```json
{
  "version": "component-record-scope-v1",
  "scope": "records-with-declared-wrapper-scope",
  "payloadPath": [{"namespace": "urn:owned:wrapper", "local": "Envelope"}],
  "recordPath": [
    {"namespace": "urn:owned:wrapper", "local": "Records"},
    {"namespace": "urn:owned:wrapper", "local": "Record"}
  ],
  "opaqueExclusions": [
    {"path": [{"namespace": "http://www.w3.org/2001/XMLSchema", "local": "schema"}], "reason": "standard-schema-metadata"},
    {"path": [{"namespace": "urn:owned:wrapper", "local": "Envelope"}], "reason": "wrapper-declaration-universe"}
  ]
}
```

The path is relative to the outer response element; `recordPath` is relative to the companion output element. Both contracts are qualified independently, including when their output QNames coincide. Configuration does not merge their declarations or contact the companion service. Native checks must establish the supported wrapper structure and unique repeated-record path. The response retains the complete companion payload, including nonrecord fields; schema metadata is validated and omitted from the HTTP value. The declared scope does not claim wildcard validity against the outer declaration universe.

Scoped artifacts use a distinct version from ordinary component artifacts. Generated runtime configuration adds explicit `recordSources`, each containing the outer full `selector` and independently authorized physical `source`. Both sources and their imported bytes are freshly checked on execution. The default delivery is buffered under caller XML limits.

## Checked streaming

Configure selected SOAP 1.1 document/literal operations and handle typed records, completion and cancellation. [Checked streaming guide](checked-streaming.md)

## Independently validated application-error branches

Add `responseBranches` only when an operation already has a scoped `recordProjections` success association and a separately authorized complete output grammar for each application error. The default single-boundary projection keeps its existing behavior. A consumer that owns one consolidated replacement grammar can continue using ordinary native choices and its own application adapter.

Each entry has `version: "component-response-branches-v1"`, the outer operation's full `selector`, and one to eight `branches`. Each branch supplies a unique `id`, physical `source`, full error-operation `selector`, exact expanded-name `path`, and `resources` containing the original logical URI and SHA-256 digest of every resource in that error grammar's complete root/import closure. Optional `standardLibraries` requires explicit authorization just as it does for companion mappings.

```json
{
  "responseBranches": [{
    "version": "component-response-branches-v1",
    "selector": {
      "portType": {"namespace": "urn:owned:outer", "local": "PortType"},
      "binding": {"namespace": "urn:owned:outer", "local": "Binding"},
      "operation": "Fetch"
    },
    "branches": [{
      "id": "application-error",
      "source": "/authorized/contracts/error.wsdl",
      "selector": {
        "portType": {"namespace": "urn:owned:outer", "local": "PortType"},
        "binding": {"namespace": "urn:owned:outer", "local": "Binding"},
        "operation": "Fetch"
      },
      "path": [
        {"namespace": "", "local": "Wrapper"},
        {"namespace": "", "local": "Response"},
        {"namespace": "urn:owned:payload", "local": "ApplicationError"}
      ],
      "resources": [
        {"uri": "file:///authorized/contracts/error.wsdl", "digest": "REPLACE_WITH_SHA256_OF_ORIGINAL_ERROR_WSDL_BYTES"},
        {"uri": "file:///authorized/contracts/payload.xsd", "digest": "REPLACE_WITH_SHA256_OF_ORIGINAL_IMPORTED_XSD_BYTES"}
      ]
    }]
  }]
}
```

Merge this fragment into the explicit component configuration, retain the outer success association, and replace every path, selector and digest with the consumer's independently authorized values. The discriminator path is relative to the complete output element and has at most sixteen steps. Empty namespace strings mean genuinely unqualified wrappers; prefixes, local-name searches and descendant searches cannot substitute for these expanded names.

Native planning proves the success and error discriminators disjoint and rejects duplicate, overlapping, unknown or ambiguous paths. Runtime observes the bounded SOAP envelope once, selects one branch, and validates that branch's complete output grammar in its independent declaration universe. Required wrapper attributes, field order, namespace identity and scalar constraints remain authoritative; a malformed selected error never falls back to success or another error grammar.

For SOAP 1.1 and SOAP 1.2, a validated companion success retains its HTTP 200 record value. A recognized application error returns HTTP 502 with `{ "kind": "application-error", "branch": "application-error", "value": ... }`; the validated value retains the error grammar's wrappers and attributes. SOAP Faults remain separate HTTP 502 outcomes with `kind: "soap-fault"`; invalid selected payloads return ordinary checked failures without an application value. No vendor code selects an HTTP status automatically. Generated TypeScript results and OpenAPI schemas describe the same outcomes.

Branch-enabled capsules use separately versioned compatibility and require `checkedComponentRuntimeV4` for SOAP 1.1 or `checkedComponentRuntimeV5` for SOAP 1.2. Regenerate the complete client, capsule, gateway, host and OpenAPI set together; existing runtimes refuse branch artifacts, and existing single-boundary artifacts retain their meanings. Changing branch identity, path, source bytes or outcome policy requires regeneration and qualification.

Generated `source-resources.json` includes owner-relative `branchSources` and matching effective source snapshots, so ordinary startup reconstructs every branch offline after project relocation. Original authoring pins and correction provenance are retained separately from effective snapshot digests. Advanced runtime configuration supplies `branchSources: [{selector, branch, source}]` alongside complete explicit source permissions; embedded capsule bytes grant no authority, and missing imports or stale source digests refuse before SOAP dispatch. Caller cancellation and XML limits apply across selection and complete selected validation.

This opt-in family is buffered and operation-scoped. Streaming, per-record errors, scalar-based discriminators, namespace stripping, permissive wildcards and arbitrary recursive branch selection remain outside its contract. Installed synthetic SOAP/HTTP qualification establishes the bounded mechanism; provider, security and business acceptance still require consumer evidence.

## Native facets, lists and lexical atomic unions

Checked component requests, responses and declared faults support named, inline and inherited string length/whitespace restrictions, native-supported XSD patterns on strings and numeric families, and exact bounds/digit constraints on int32 and string-encoded integer/decimal values. Native scalar formation and membership remain authoritative, including Unicode character counts, inherited pattern layers, enumeration and default/fixed assessment. JSON schemas describe the actual representation; they do not translate XSD regex or put numeric keywords on exact decimal strings.

Ordinary lists remain ordered arrays of selected item values. Patterned int items such as `+007` retain item strings; list-level patterns can require a single whole-list lexical string. Repeated XML elements remain distinct from one list-valued scalar. A list in a scalar identity holder or attribute entry keeps its complete encoding under `$value`.

Qualified union members include atomic string, decimal/integer, Boolean, floating-point, calendar, duration, binary, URI and QName families. A union may also select a list of qualified atomic values, including a list whose item selects among qualified atomic union members. Unions without a QName member use one complete lexical string before member-specific normalization. Native validation chooses the first successful effective member on every fresh inverse. A union-level facet failure is terminal.

Fixed checks compare native typed values: a string-selected `"1"` does not equal decimal-selected `"+1"`, while equal decimal/integer spellings remain equal. Defaults retain their source lexical witness so normalization cannot change member selection. Present empty elements and missing constrained attributes follow existing augmentation rules; absent optional elements stay absent, and fixed elements cannot be nil. Existing literal header declarations share these scalar rules without changing processor authority or Body-before-header-fault ordering.

Lists of these qualified atomic unions use dense ordered arrays of lexical strings, except when an existing list-level pattern requires a single whole-list lexical witness. Empty strings, numbers, booleans, tagged objects and items containing XML whitespace refuse before dispatch; an item cannot be trimmed or split to rescue it. Empty arrays require native zero-item validity. XML whitespace separates incoming tokens, while signs, zeros, scale and permitted non-XML whitespace within a string token retain their spelling and order.

Every inverse reassesses each token in native effective-member order; union-facet failure after selection is terminal. Fixed and enumeration constraints compare native ordered typed item values: string-selected `"1"` differs from decimal-selected `"+1"`, while equal decimal/integer aliases remain equal. Source defaults/fixed values preserve their lexical witnesses and existing absent/present-empty, inherited attribute and nil rules. RPC lists and heterogeneous standalone RPC union parts remain excluded.

Invalid input refuses before SOAP dispatch; invalid upstream responses and declared faults return non-success without a value. Strict and lax known declarations retain their scalar constraints; skip data remains lexical even when a name resembles a declared constrained type. Existing nil, attribute, namespace, mixed/open and companion mappings retain their separate native duties.

`test/conformance/fixtures/assessment/facets.wsdl`, `assessment/atomic-unions.wsdl`, `assessment/atomic-union-lists.wsdl` and the installed gateway harness exercise these families through independent JSON and namespace-aware SOAP. The source rules still apply to facets and list formation. For example, a list cannot have a union item that itself selects a list. Document-wide values, dynamic types and wider faceted families retain their existing qualification boundaries.

### Scalar-base complex-content extension

An extension with absent or empty-sequence local content and effective `mixed="false"` can inherit an already qualified complex base's exact simple datatype. The checked path assesses the full derivation and inherited attributes before publishing a `$value` record. Source defaults and fixed values use the inherited scalar. Changing the local content to include a particle or making it effectively mixed prevents this form from qualifying.

Both original #478 schema inputs and the owned WSDL pair are covered. The generated SOAP 1.1/1.2 and installed tests verify `$value` and reject malformed input, invalid upstream XML and mismatched source artifacts. The [Part A checkpoint](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/docs/roadmap/checked-part-a-coverage.md) records the source rules and compatibility results.

### Expanded QName values

Replace a legacy QName string such as `"p:Item"` with `{"namespace":"urn:items","local":"Item"}`, using the URI that `p` binds in the original XML. A QName with no namespace uses `"namespace":""`. The generated client and gateway select a bound prefix when constructing the XML and decode the instance QName to its expanded name. JSON values carry namespace identity across generation and transport even when the wire uses a different prefix.

The checked document/literal profile supports QName elements, known attributes, simple content under `$value`, QName lists and nillable elements through the existing nil contract. Nonempty namespace strings must be XML 1.0 URI references. Enumeration and fixed values compare expanded names. A QName taken from a source default or fixed value resolves in the original declaration scope. An optional attribute or simple-content text supplied with that exact source value can remain implicit on the wire, allowing other values on the element to use different bindings. Unknown instance prefixes, malformed JSON names and a different URI under an otherwise identical local name fail the applicable native checks.

For a union with a QName member, use `{"$value":"p:Item","$namespaces":{"p":"urn:items"}}`. Use the same holder for an entire QName-bearing list of unions. The lexical value can select any member from the source declaration order. If the SOAP wrapper would introduce a binding that changes the supplied scope, the request refuses before dispatch. Named wildcard records retain their protected lexical scope, so supply compatible scope bindings when a QName in that record needs a prefix.

The [QName fixture and acceptance evidence](https://github.com/TechSpokes/typescript-wsdl-client/blob/main/docs/roadmap/checked-part-a-coverage.md#candidate-coverage) cover generated and installed requests, responses, faults and the outgoing header guard. Prefix-dependent QName pattern witnesses and QName-valued RPC parts have separate qualification requirements.

## Existing direct-runtime clients

Generation supports legacy and `checked-components-v1`. The unpublished intermediate `checked-direct-v1` pipeline and `checkedDirect` option have been removed. For its former Forecast examples, select `checked-components-v1`, omit the old configuration or change `selector` to `selectors: [selector]`, and regenerate the complete project.

The shipped `checkedDirectRuntimeV1` binding remains available for clients issued by v1.1.5. Its protocol, flat string/int32/Boolean grammar, physical-source checks and explicit owned IPv4-loopback endpoint authorization remain unchanged. This compatibility binding does not provide another generation workflow. Frozen published-producer client/capsule fixtures exercise it against the installed candidate runtime.

Generated `buildServer` accepts runtime cancellation, timeout and XML limits. Ordinary execution has no implicit profiling quota or deadline. Project artifacts must be within `appDir` and nonoverlapping; generator-owned files regenerate together, while consumer scaffolds retain their skip/force rules.

## Validation and coverage evidence

Regenerate with 1.4.1 or later to compose checked OpenAPI documents through `composeOpenApiDocuments`. Documentation definitions are relocated into operation- and role-scoped components for ungrouped shapes; configured grouped names remain unchanged. Runtime draft-07 schemas, capsules and native supplemental validation retain their existing contracts.

Composition preserves structural JSON documentation, not complete native XML equivalence. Archived 1.4.0 documents with embedded schema resources still refuse composition; updating the runtime package alone does not repair those documents.

OpenAPI documentation uses 3.1.1 with separate draft-07 HTTP runtime plans. Route-local Ajv disables coercion, default insertion and property removal, and preserves unrelated host policy. The native runtime explicitly converts validated HTTP values through the issued mapping, performs actual SOAP execution and independently validates response/fault XML. HTTP response validation also runs independently of serializer selection; JSON serialization preserves the validated values.

`client/inventory.json` and the API result's `checked` field list every discovered portType operation, selected service/port/binding, requested/generated operation and unselected operations. Generation records `executed:false`; it does not claim a SOAP call occurred. Refused selection diagnostics name the requested operation and zero generated/executed operations. Unselected operations remain unassessed.

When the checked source closure contains WSDL annotations on bindings, messages or services, the inventory includes their text under `wsdlDocumentation`. Entries use expanded names and carry documented parts or ports as children. Operation and XSD annotations appear in the generated clients and OpenAPI.

Generated tests check scaffolding and invalid HTTP refusal without authorizing upstream transactions. The repository's `checked-gateway-installed.test.ts` separately packs and installs the candidate outside the checkout, invokes installed CLI/API, typechecks/tests/builds the projects and starts a separate process with checkout filesystem access denied. Independent XML and JSON expectations check normal exchanges, SOAPAction, namespaces, order, optional/repeated values, declared faults and invalid input/upstream/artifact/permission cases.

Synthetic success establishes this delivery only. Positive representative real-service qualification and measured operation/family expansion remain under [#397](https://github.com/TechSpokes/typescript-wsdl-client/issues/397); production endpoint/security qualification remains under #190/#191. The broader [#401](https://github.com/TechSpokes/typescript-wsdl-client/issues/401) outcome and full-profile owners remain open.
