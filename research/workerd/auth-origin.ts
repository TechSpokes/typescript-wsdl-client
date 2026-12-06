import assert from 'node:assert/strict';
import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto';
import {createServer} from 'node:http';
import type {Socket} from 'node:net';
import {text} from 'node:stream/consumers';
import {readWireElements} from '../../test/helpers/streamWireXml.js';

/** Synthetic NTLMv2 origin. A valid proof must answer the challenge issued on its own socket. */
export function ntlmOrigin() {
  const exchanges: {socket: Socket; type: number; call: string; valid?: boolean}[] = [];
  const challenges = new WeakMap<Socket, {nonce: Buffer; call: string}>();
  const domain = Buffer.from('Domain', 'utf16le');
  const proofKey = createHmac('md5', Buffer.from('a4f49c406510bdcab6824ee7c30fd852', 'hex'))
    .update(Buffer.from('USERDomain', 'utf16le')).digest();
  const overlap = new Set<string>();
  let release!: () => void;
  const bothChallenges = new Promise<void>(resolve => {release = resolve;});
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.url, '/ntlm');
      let call = 'GET';
      if (req.method === 'POST') {
        assert.match(req.headers['content-type'] ?? '', /application\/soap\+xml;.*action="urn:query"/);
        const tags = readWireElements(await text(req));
        assert.deepEqual(tags.map(tag => tag.name), ['{http://www.w3.org/2003/05/soap-envelope}Envelope',
          '{http://www.w3.org/2003/05/soap-envelope}Body', '{urn:workers:exchange}Request']);
        call = tags[2]!.text;
      } else assert.equal(req.method, 'GET');
      const auth = req.headers.authorization;
      const message = auth?.startsWith('NTLM ') ? Buffer.from(auth.slice(5), 'base64') : undefined;
      const type = message?.readUInt32LE(8) ?? 0;
      if (message) assert.equal(message.toString('ascii', 0, 8), 'NTLMSSP\0');
      const event = {socket: req.socket, type, call, valid: false};
      exchanges.push(event);
      res.setHeader('content-length', '0');
      if (type === 1) {
        const nonce = randomBytes(8), challenge = Buffer.alloc(48 + domain.length + 4);
        challenges.set(req.socket, {nonce, call});
        challenge.write('NTLMSSP\0'); challenge.writeUInt32LE(2, 8);
        challenge.writeUInt16LE(domain.length, 12); challenge.writeUInt16LE(domain.length, 14); challenge.writeUInt32LE(48, 16);
        challenge.writeUInt32LE(0x00880201, 20); nonce.copy(challenge, 24); domain.copy(challenge, 48);
        challenge.writeUInt16LE(4, 40); challenge.writeUInt16LE(4, 42); challenge.writeUInt32LE(48 + domain.length, 44);
        if (call === 'left' || call === 'right') {
          overlap.add(call);
          if (overlap.size === 2) release();
          await bothChallenges;
        }
        res.writeHead(401, {'www-authenticate': 'NTLM ' + challenge.toString('base64')}).end();
      } else if (type === 3 && message) {
        const challenge = challenges.get(req.socket);
        challenges.delete(req.socket);
        const offset = message.readUInt32LE(24), length = message.readUInt16LE(20);
        assert(length >= 16 && offset + length <= message.length);
        const nt = message.subarray(offset, offset + length);
        event.valid = challenge?.call === call && timingSafeEqual(nt.subarray(0, 16),
          createHmac('md5', proofKey).update(challenge.nonce).update(nt.subarray(16)).digest());
        if (event.valid && req.method === 'POST') {
          const body = '<s:Envelope xmlns:s="http://www.w3.org/2003/05/soap-envelope"><s:Body><e:Reply xmlns:e="urn:workers:exchange">' +
            'authenticated</e:Reply></s:Body></s:Envelope>';
          res.writeHead(200, {'content-length': Buffer.byteLength(body), 'content-type': 'application/soap+xml'}).end(body);
        } else res.writeHead(event.valid ? 200 : 403).end();
      } else res.writeHead(401, {'www-authenticate': 'NTLM'}).end();
    } catch {res.writeHead(500).end();}
  });
  server.once('close', release);
  return {server, exchanges};
}
