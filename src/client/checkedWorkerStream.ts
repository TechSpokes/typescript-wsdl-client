import type {CheckedStream, CheckedStreamCompletion} from './checkedStream.js';
import {encodeNdjsonRecord, NDJSON_COMPLETION_LINE} from '../runtime/ndjson.js';

/** Keep the ordinary checked error response available until the first item passes validation.
 * @param stream Checked iterator that throws on failed completion.
 * @param validate Generated gateway record validator.
 * @param completionMarker Enable record envelopes and a terminal line on successful exhaustion.
 */
export async function checkedWorkerNdjsonResponse<T>(stream: CheckedStream<T>, validate: (item: T) => boolean, completionMarker = false):
  Promise<Response | Exclude<CheckedStreamCompletion, {kind: 'complete'}>> {
  const iterator = stream.records[Symbol.asyncIterator]();
  let first = await iterator.next().catch(() => undefined);
  if (!first) {
    const result = await stream.completion;
    if (result.kind === 'complete') throw new Error('Missing checked stream outcome');
    return result;
  }
  const headers = {'content-type': 'application/x-ndjson', 'cache-control': 'no-store, no-transform'};
  if (first.done) return new Response(completionMarker ? NDJSON_COMPLETION_LINE : null, {headers});
  if (!validate(first.value)) {
    stream.cancel();
    return {kind: 'value-invalid', rule: 'http-stream-item-shape', usage: {nodes: 0, work: 0}};
  }
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const next = first ?? await iterator.next();
        if (!first && !next.done && !validate(next.value)) throw new Error('http-stream-item-shape');
        first = undefined;
        if (next.done) {
          if (completionMarker) controller.enqueue(encoder.encode(NDJSON_COMPLETION_LINE));
          controller.close();
        } else controller.enqueue(encoder.encode(encodeNdjsonRecord(next.value, completionMarker)));
      } catch {
        stream.cancel();
        controller.error(new Error('Checked SOAP stream failed'));
      }
    },
    cancel() {stream.cancel();},
  }, {highWaterMark: 0});
  return new Response(body, {headers});
}
