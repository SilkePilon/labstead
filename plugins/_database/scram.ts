import { HostError } from '@labstead/sdk';
import type { Any } from '../_media/api.ts';
import { bytesOf, fromBase64, toBase64, xor } from './bytes.ts';

type Kind = 'sha1' | 'sha256';
const NO_BINDING = 'biws';
const NONCE = 18;

const valuesOf = (message: string) =>
  Object.fromEntries(message.split(',').map((part) => [part.slice(0, 1), part.slice(2)])) as Record<string, string>;

export class Scram {
  readonly #lab: Any;
  readonly #kind: Kind;
  readonly #secret: string;
  readonly #bare: string;
  readonly #nonce: string;
  #expected = '';

  constructor(lab: Any, { kind, secret, user }: { kind: Kind; secret: string; user: string }) {
    this.#lab = lab;
    this.#kind = kind;
    this.#secret = secret;
    this.#nonce = toBase64(crypto.getRandomValues(new Uint8Array(NONCE)));
    this.#bare = `n=${user.replaceAll('=', '=3D').replaceAll(',', '=2C')},r=${this.#nonce}`;
  }

  first(): string {
    return `n,,${this.#bare}`;
  }

  async #sign(key: Uint8Array, text: string): Promise<Uint8Array> {
    return fromBase64(await this.#lab.hash(this.#kind, bytesOf(text), { key, as: 'base64' }));
  }

  async answer(challenge: string): Promise<string> {
    const { r: nonce = '', s: salt = '', i: rounds } = valuesOf(challenge);
    if (!nonce.startsWith(this.#nonce)) throw new HostError('answer', 'The server mixes up two sign-ins');
    const salted = fromBase64(
      await this.#lab.hash(this.#kind, this.#secret, {
        salt: fromBase64(salt),
        rounds: Number(rounds),
        as: 'base64',
      }),
    );
    const start = `c=${NO_BINDING},r=${nonce}`;
    const talk = `${this.#bare},${challenge},${start}`;
    const clientKey = await this.#sign(salted, 'Client Key');
    const stored = fromBase64(await this.#lab.hash(this.#kind, clientKey, { as: 'base64' }));
    const proof = xor(clientKey, await this.#sign(stored, talk));
    this.#expected = toBase64(await this.#sign(await this.#sign(salted, 'Server Key'), talk));
    return `${start},p=${toBase64(proof)}`;
  }

  check(last: string): void {
    if (valuesOf(last).v !== this.#expected) throw new HostError('login', 'The server does not know the password');
  }
}
