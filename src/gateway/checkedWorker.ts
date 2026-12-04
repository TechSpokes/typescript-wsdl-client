import {createRequire} from 'node:module';
import {Ajv} from 'ajv';

export type GatewayTarget = 'fastify' | 'cloudflare-workers';

/** Reject host-specific controls before any checked artifacts are written. */
export function assertGatewayTarget(target?: GatewayTarget, options: {host?: string; port?: number; test?: unknown} = {}): void {
  if (target === undefined || target === 'fastify') return;
  if (target !== 'cloudflare-workers') throw new TypeError('Unknown checked gateway target');
  if (options.host !== undefined || options.port !== undefined || options.test !== undefined)
    throw new TypeError('Workers use Wrangler host and port settings. Generated Fastify tests require the fastify target');
}

/** Compile the same strict route schemas ahead of time for isolates that disallow dynamic code generation. */
export function workerValidators(schemas: Record<string, object>) {
  const ajv = new Ajv({coerceTypes: false, useDefaults: false, removeAdditional: false, ownProperties: true,
    strict: true, allErrors: true, code: {source: true, esm: true}});
  const validators: Record<string, string> = {};
  for (const [name, schema] of Object.entries(schemas)) {
    ajv.addSchema(schema, name);
    validators['validate' + name[0]!.toUpperCase() + name.slice(1)] = name;
  }
  const compile: typeof import('ajv/dist/standalone/index.js').default = createRequire(import.meta.url)('ajv/dist/standalone');
  return {source: compile(ajv, validators), declarations: Object.keys(validators)
    .map(name => `export function ${name}(value: unknown): boolean;\n`).join('')};
}
