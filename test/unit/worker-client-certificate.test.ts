import {describe, expect, it, vi} from 'vitest';
import {fetchCertificateEntity} from '../../src/compiler/workerClientCertificate.js';

describe('checked certificate fetch', () => {
  it('passes the checked request and cancellation signal to the binding', async () => {
    const controller = new AbortController();
    const sent = vi.fn<typeof fetch>(async (_url, init) => {
      expect(init?.signal).toBe(controller.signal);
      expect(init?.redirect).toBe('manual');
      expect(init?.method).toBe('POST');
      expect(init?.body).toBe('<soap/>');
      expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fixture');
      expect(new Headers(init?.headers).get('accept-encoding')).toBe('identity');
      return new Promise<Response>((_resolve, reject) => {
        init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason), {once: true});
      });
    });
    const pending = fetchCertificateEntity({fetch: sent}, 'https://service.test/soap', '<soap/>',
      {authorization: 'Bearer fixture'}, controller.signal, 100);
    controller.abort();
    await expect(pending).rejects.toBe(controller.signal.reason);
    expect(sent.mock.calls[0]?.[0]).toBe('https://service.test/soap');
  });

  it('accepts an exact byte limit and cancels an oversized response while reading it', async () => {
    const signal = new AbortController().signal;
    const read = (stream: ReadableStream<Uint8Array>) => fetchCertificateEntity({fetch: async () => new Response(stream)},
      'https://service.test/soap', '<soap/>', {}, signal, 3);
    const exact = await read(new ReadableStream({start(controller) {
      controller.enqueue(Uint8Array.of(1)); controller.enqueue(Uint8Array.of(2, 3)); controller.close();
    }}));
    expect([...exact.bytes]).toEqual([1, 2, 3]);
    const cancel = vi.fn();
    const oversized = new ReadableStream<Uint8Array>({start(controller) {
      controller.enqueue(Uint8Array.of(1, 2, 3)); controller.enqueue(Uint8Array.of(4));
    }, cancel});
    await expect(read(oversized)).rejects.toMatchObject({kind: 'resource-limit', rule: 'HTTP response byte limit'});
    expect(cancel).toHaveBeenCalledOnce();
    expect(oversized.locked).toBe(false);
  });
});
