import {BufferedHttpEntityError} from './bufferedHttpEntity.js';
import type {WorkerClientCertificate} from './directSoap.js';

type CertificateBinding = Pick<typeof globalThis, 'fetch'>;
const bindings = new WeakMap<WorkerClientCertificate, CertificateBinding>();

/** Issue an opaque request-local handle for the generated host's configured certificate binding. */
export function issueWorkerClientCertificate(binding: CertificateBinding): WorkerClientCertificate {
  const handle = Object.freeze({kind: 'cloudflare-mtls'} as const);
  bindings.set(handle, binding);
  return handle;
}

export function resolveWorkerClientCertificate(handle: WorkerClientCertificate): CertificateBinding | undefined {
  return bindings.get(handle);
}

/** Capture the identity-coded entity. Fetch exposes decoded streams for compressed responses. */
export async function fetchCertificateEntity(binding: CertificateBinding, url: string, data: string, fields: Record<string, string>,
  signal: AbortSignal, maxBytes: number) {
  const headers = new Headers(fields);
  headers.set('accept-encoding', 'identity');
  const res = await binding.fetch(url, {method: 'POST', headers, body: data, redirect: 'manual', signal});
  const encoding = res.headers.get('content-encoding');
  if (encoding && encoding.trim().toLowerCase() !== 'identity') {
    await res.body?.cancel().catch(() => {});
    throw new BufferedHttpEntityError('unsupported', 'certificate transport requires identity content encoding');
  }
  const chunks: Buffer[] = [];
  let length = 0;
  if (res.body) {
    const reader = res.body.getReader();
    try {
      for (;;) {
        const {done, value} = await reader.read();
        if (done) break;
        if (value.byteLength > maxBytes - length) throw new BufferedHttpEntityError('resource-limit', 'HTTP response byte limit');
        chunks.push(Buffer.from(value.buffer, value.byteOffset, value.byteLength));
        length += value.byteLength;
      }
    } catch (error) {await reader.cancel().catch(() => {}); throw error;}
    finally {reader.releaseLock();}
  }
  const fieldsReceived: Record<string, string | string[]> = Object.create(null) as Record<string, string | string[]>;
  res.headers.forEach((value, name) => {fieldsReceived[name] = value;});
  if (res.headers.has('set-cookie')) {
    const headers = res.headers as Headers & {getAll?(name: string): string[]};
    fieldsReceived['set-cookie'] = headers.getAll?.('set-cookie') ?? headers.getSetCookie();
  }
  return {bytes: Buffer.concat(chunks, length), status: res.status, headers: fieldsReceived};
}
