declare module 'cloudflare:workers' {
  export const env: {readonly SOAP_MTLS?: Pick<typeof globalThis, 'fetch'>};
}
