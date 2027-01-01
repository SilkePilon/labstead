import { createHash, generateKeyPairSync, type KeyObject, randomBytes, sign } from 'node:crypto';
import type { Visitor } from './server.ts';

const hash = (data: string | Buffer) => createHash('sha256').update(data).digest();
const head = (type: number, size: number) =>
  size < 24
    ? Buffer.from([(type << 5) | size])
    : size < 256
      ? Buffer.from([(type << 5) | 24, size])
      : Buffer.from([(type << 5) | 25, size >> 8, size & 255]);
const int = (value: number) => (value < 0 ? head(1, -1 - value) : head(0, value));
const bytes = (value: Buffer) => Buffer.concat([head(2, value.length), value]);
const text = (value: string) => Buffer.concat([head(3, value.length), Buffer.from(value)]);
const map = (...pairs: [Buffer, Buffer][]) => Buffer.concat([head(5, pairs.length), ...pairs.flat()]);

interface Options {
  challenge: string;
  rp?: { id: string; name: string };
  rpId?: string;
  user?: { name: string; displayName: string };
  message?: string;
}
export class Authenticator {
  readonly id = randomBytes(32);
  readonly key: KeyObject;
  private readonly open: KeyObject;
  private count = 0;

  constructor() {
    const pair = generateKeyPairSync('ec', { namedCurve: 'P-256' });
    this.key = pair.privateKey;
    this.open = pair.publicKey;
  }
  private data(host: string, flags: number, more: Buffer = Buffer.alloc(0)) {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(++this.count);
    return Buffer.concat([hash(host), Buffer.from([flags]), count, more]);
  }
  private client(type: string, challenge: string, origin: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  }
  create({ challenge, rp }: Options, origin: string) {
    const { x, y } = this.open.export({ format: 'jwk' });
    const key = map(
      [int(1), int(2)],
      [int(3), int(-7)],
      [int(-1), int(1)],
      [int(-2), bytes(Buffer.from(x!, 'base64url'))],
      [int(-3), bytes(Buffer.from(y!, 'base64url'))],
    );
    const size = Buffer.from([0, this.id.length]);
    const data = this.data(rp!.id, 0x45, Buffer.concat([Buffer.alloc(16), size, this.id, key]));
    const id = this.id.toString('base64url');
    return {
      id,
      rawId: id,
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: this.client('webauthn.create', challenge, origin).toString('base64url'),
        attestationObject: map(
          [text('fmt'), text('none')],
          [text('attStmt'), map()],
          [text('authData'), bytes(data)],
        ).toString('base64url'),
        transports: ['internal'],
      },
    };
  }
  get({ challenge, rpId }: Options, origin: string) {
    const data = this.data(rpId!, 0x05);
    const client = this.client('webauthn.get', challenge, origin);
    const id = this.id.toString('base64url');
    return {
      id,
      rawId: id,
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: client.toString('base64url'),
        authenticatorData: data.toString('base64url'),
        signature: sign('sha256', Buffer.concat([data, hash(client)]), this.key).toString('base64url'),
      },
    };
  }
  async register(visitor: Visitor, origin: string, ticket?: string) {
    const options = (await (
      await visitor.fetch(`/api/auth/passkey/generate-register-options${ticket ? `?context=${ticket}` : ''}`)
    ).json()) as Options;
    if (!options.challenge) throw new Error(options.message);
    const response = await visitor.post(
      '/api/auth/passkey/verify-registration',
      { response: this.create(options, origin), ...(ticket ? { createSession: true } : {}) },
      { origin },
    );
    return { options, response };
  }
  async enter(visitor: Visitor, origin: string) {
    const options = (await (await visitor.fetch('/api/auth/passkey/generate-authenticate-options')).json()) as Options;
    return visitor.post('/api/auth/passkey/verify-authentication', { response: this.get(options, origin) }, { origin });
  }
}
