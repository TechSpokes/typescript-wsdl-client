# Checked Forecast gateway in workerd

The proof of concept runs the generated `checked-components-v1` Forecast client in a local Cloudflare Worker. A separate Node HTTP server observes the SOAP request and supplies an independent SOAP 1.1 response. The Worker uses the existing checked runtime to reconstruct the operation, serialize the request, and validate the response.

## Reproduce the round trip

Use Node 24 or newer. From the repository root, install the checkout's dependencies and run the [verification driver](../workerd/verify.ts).

```bash
npm ci
npm exec -- tsx research/workerd/verify.ts
```

The driver installs pinned Wrangler tooling into a unique verification directory, generates the client and HTTP schemas from the [Forecast WSDL](../../docs/examples/checked-forecast.wsdl), type-checks the Worker, and builds the bundle with `wrangler deploy --dry-run`. Miniflare starts `workerd` and the driver sends a real HTTP POST to it. Both listeners bind to loopback on ephemeral ports. The directory is removed on success and printed on failure for inspection.

## Observed behavior

- `POST /v1/forecast/GetForecast` with `{"city":"Paris","days":2}` returned HTTP 200 with `{"city":"Paris","temperature":[7,-2],"complete":true}`.
- The SOAP server received `POST /forecast`, the action `"urn:checked:GetForecast"`, and the expected XML namespaces and values.
- A string value for `days` returned HTTP 400 before dispatch.
- A non-integer temperature in the SOAP response returned HTTP 502.

## Where the generated app breaks

| Probe | Observed result |
| --- | --- |
| Generated Fastify app with the package-root runtime import | The bundle built, then startup failed with `Module not found: ../../package.json`. The package root initialized the checked assessment compiler inside the Worker. |
| Generated Fastify app importing only the checked runtime | Request-time boot stalled in Avvio until the REST test timed out. Moving `buildServer()` to top level failed because the entrypoint awaited an asynchronous result during startup. |
| Fetch handler with Wrangler's default Axios resolution | Axios's browser build encountered `Unsupported cache mode: default`. |
| Fetch handler with Axios's Node build and bundled WSDL and capsule | The generated client completed the REST/SOAP round trip using the existing checked SOAP transport. |

The [Fetch handler](../workerd/worker.tpl.txt) reads the generated WSDL snapshot and capsule from the read-only `/bundle` virtual filesystem. The REST request and response validators are compiled from the generated schemas before bundling. This is a local HTTP result for one buffered operation. Production deployment, HTTPS and authentication profiles, SOAP fault parity, and larger contracts require separate checks.

## Outbound client certificates

Run `npm run research:workerd:auth` for the [authentication experiment](../workerd/verify-auth.ts). It installs the branch's tarball into a generated Workers app, type-checks it with Wrangler's binding types, and builds it with a research-only [HTTP adapter](../workerd/certificate-http.tpl.txt). The adapter uses `env.PROBE_MTLS.fetch()` to preserve the original experiment independently of the generated Worker's opt-in `SOAP_MTLS` binding. The generated routes, SOAP validation and REST response mapping run normally.

The local origin requires a TLS client certificate and verifies its fingerprint before accepting a SOAP request. Omitting the client keypair or removing trust in the origin each produced HTTP 502 with zero origin HTTP requests. Supplying both produced REST 200 with the JSON string `"authenticated"` after one verified SOAP 1.2 request.

The local binding is a native workerd network service with a fixture keypair and trust anchor. The fixture uses the same self-signed certificate for the client and server roles. Wrangler's dry run checks the binding declaration. Cloudflare's managed certificate store requires a remote binding for a live test. [Local binding support](https://developers.cloudflare.com/workers/local-development/bindings-per-env/)

### Original qualification criteria

1. Select the outbound transport explicitly in the generated Worker and bind it to the authorized HTTPS endpoint.
2. Carry the certificate binding through checked execution so a WSDL policy requiring a client certificate can select it.
3. Qualify redirects, cancellation, byte limits, compressed entities and duplicate response headers through Fetch.
4. Verify the deployed binding against an origin that checks the client identity and rejects an unauthenticated connection.

The experimental adapter checks the exact endpoint, disables redirect following, forwards the cancellation signal and reads identity-encoded bytes under the checked response limit. The generated Worker's supported configuration and local verification are described in the [checked gateway reference](../../docs/checked-gateway.md#outbound-mutual-tls). Cloudflare documents restrictions for origins behind its proxy. [Workers mTLS binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/mtls/)

## NTLM connection ownership

The [probe entry](../workerd/auth-entry.tpl.txt) calls the generated checked SOAP route below the stock Worker's NTLM profile guard. The independent [loopback origin](../workerd/auth-origin.ts) issues a fresh challenge per socket, verifies the NTLMv2 proof on that same socket and checks every SOAP POST. For the overlap test it waits for both negotiations to arrive before releasing either challenge.

| Transport tested | Local result |
|---|---|
| Node HTTP control | Three exchanges on one socket, valid NTLMv2 proof |
| Workerd HTTP client | Three exchanges on one socket, valid NTLMv2 proof |
| Generated checked SOAP route | One authenticated SOAP 1.2 call returned REST 200 |
| Two overlapping checked SOAP calls | Both returned REST 200, each handshake stayed on its own socket |
| Worker-owned TCP socket | Three HTTP exchanges on one explicit socket, valid NTLMv2 proof |

These are local HTTP results with synthetic credentials. Microsoft requires multiple NTLM exchanges on the same connection. Workers' HTTPS agent delegates connection management to the platform, so a gateway using that API cannot require a particular connection for the next request. The stock Worker continues to refuse the NTLM profile. [Microsoft HTTP authentication](https://learn.microsoft.com/en-us/windows/win32/winhttp/authentication-in-winhttp) · [Cloudflare HTTPS agent](https://developers.cloudflare.com/workers/runtime-apis/nodejs/https/#agent)

The socket control demonstrates a way to own the connection explicitly. Its HTTP reader handles only the fixture's bodyless replies. A supported NTLM transport would need verified TLS, HTTP framing, cancellation, bounded handshake retries, identical SOAP POST replay and isolation between callers. It would also need a hosted trial against a reachable NTLM service. [Workers TCP socket restrictions](https://developers.cloudflare.com/workers/runtime-apis/tcp-sockets/#troubleshooting)
