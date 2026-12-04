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
