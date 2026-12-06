import type {CheckedStreamXmlLimits} from '../compiler/componentStreamSoap.js';
import {dataOwnership} from '../compiler/dataOwnership.js';
import type {DirectXmlLimits} from '../compiler/directCodec.js';

export interface CheckedWorkerStreamOptions {
  readonly timeoutMs?: number;
  readonly limits?: CheckedStreamXmlLimits;
}

interface CheckedWorkerBufferedOptions {
  readonly timeoutMs?: number;
  readonly limits?: DirectXmlLimits;
}

function isBindingObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && [null, Object.prototype].includes(Object.getPrototypeOf(value));
}

function bindingOptions(binding: unknown, kind: 'stream' | 'buffered'): Record<string, unknown> | undefined {
  if (binding === undefined) return undefined;
  const value: unknown = typeof binding === 'string' ? JSON.parse(binding) : binding;
  if (!isBindingObject(value) || Object.keys(value).some(key => key !== 'timeoutMs' && key !== 'limits')) {
    throw new TypeError(`Expected checked SOAP ${kind} options`);
  }
  return value;
}

/** Read the stream-only deployment variable for a selected NDJSON route. */
export function checkedWorkerStreamOptions(binding: unknown): CheckedWorkerStreamOptions | undefined {
  return bindingOptions(binding, 'stream') as CheckedWorkerStreamOptions | undefined;
}

/** Read deployment-selected limits for a buffered SOAP route.
 * @param binding Wrangler JSON variable or JSON text from a secret.
 * @param caller Existing host options whose other XML limits remain in force.
 * @returns Optional controls in the checked client runtime's format.
 * @throws If the binding contains unsupported fields or invalid limits.
 * @since Unreleased
 */
export function checkedWorkerBufferedOptions(binding: unknown, caller?: Pick<CheckedWorkerBufferedOptions, 'limits'>):
  CheckedWorkerBufferedOptions | undefined {
  const options = bindingOptions(binding, 'buffered');
  if (!options) return undefined;

  const {timeoutMs, limits} = options;
  if (timeoutMs !== undefined && (typeof timeoutMs !== 'number' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 2_147_483_647)) {
    throw new TypeError('Expected buffered SOAP timeoutMs from 0 to 2147483647');
  }
  if (limits !== undefined && (!isBindingObject(limits) || Object.keys(limits).some(key => key !== 'maxBytes'))) {
    throw new TypeError('Expected buffered SOAP limits containing maxBytes');
  }
  const maxBytes = limits?.maxBytes;
  if (maxBytes !== undefined && (typeof maxBytes !== 'number' || !Number.isSafeInteger(maxBytes) || maxBytes < 1)) {
    throw new TypeError('Expected buffered SOAP maxBytes to be a positive safe integer');
  }
  if (timeoutMs === undefined && maxBytes === undefined) return undefined;
  return {
    ...(timeoutMs === undefined ? {} : {timeoutMs}),
    ...(maxBytes === undefined ? {} : {limits: {...dataOwnership.snapshot(caller?.limits), maxBytes}}),
  };
}
