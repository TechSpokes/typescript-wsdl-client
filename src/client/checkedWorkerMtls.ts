import {env} from 'cloudflare:workers';
import {issueWorkerClientCertificate} from '../compiler/workerClientCertificate.js';
import type {WorkerClientCertificate} from '../compiler/directSoap.js';

/** Resolve the certificate from this Worker's deployment, independently of request or WSDL data. */
export function workerClientCertificate(): WorkerClientCertificate {
  const binding = env.SOAP_MTLS;
  if (!binding || typeof binding.fetch !== 'function') throw new TypeError('Expected SOAP_MTLS certificate binding');
  return issueWorkerClientCertificate(binding);
}
