import { fillSecrets, HostError, hasSecret, markSecret } from '@labstead/sdk/runtime';
import { quote } from '../ssh/quote.ts';
import type { HostContext } from '../types.ts';

export const inPath = (value: string) =>
  encodeURIComponent(value).replace(/%(3A|40|24|26|2B|2C|3B|3D)/g, (code) => decodeURIComponent(code));
export const inJson = (value: string) => JSON.stringify(value).slice(1, -1);
const jsonLike = /^\s*[[{]/;
const markStart = markSecret('').slice(0, 8);
const wrappedStarts = [0, 1, 2].map((shift) =>
  Buffer.from(' '.repeat(shift) + markStart)
    .toString('base64')
    .slice(Math.ceil((shift * 4) / 3), Math.floor(((shift + markStart.length) * 4) / 3)),
);
const wrappedWord = /[A-Za-z0-9+/]{16,}={0,2}/g;

function looksLikeJson(text: string): boolean {
  if (!jsonLike.test(text)) return false;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

export class Vault {
  #values: Record<string, string>;
  #allowed: Set<string>;

  constructor({ fields, secrets }: Pick<HostContext, 'fields' | 'secrets'>) {
    this.#values = fields;
    this.#allowed = new Set(secrets);
  }

  value(name: string): string {
    if (!this.#allowed.has(name)) throw new HostError('input', `There is no secret field ${name}`);
    const value = this.#values[name];
    if (!value) throw new HostError('input', `The field ${name} is empty`);
    return value;
  }

  fill(text: string): string {
    return fillSecrets(text, (name) => this.value(name));
  }

  fillMessage(text: string): string {
    if (!hasSecret(text)) return text;
    return looksLikeJson(text) ? fillSecrets(text, (name) => inJson(this.value(name))) : this.fill(text);
  }

  fillBytes(data: string | Uint8Array): string | Uint8Array {
    if (typeof data === 'string') return this.fillMessage(data);
    const text = Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('latin1');
    return hasSecret(text) ? Buffer.from(this.fillMessage(Buffer.from(data).toString())) : data;
  }

  fillLine(data: Uint8Array): Uint8Array {
    const text = Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('latin1');
    if (!wrappedStarts.some((start) => text.includes(start))) return this.fillBytes(data) as Uint8Array;
    const filled = text.replace(wrappedWord, (word) => {
      const plain = Buffer.from(word, 'base64').toString();
      return hasSecret(plain) ? Buffer.from(this.fill(plain)).toString('base64') : word;
    });
    return this.fillBytes(Buffer.from(filled, 'latin1')) as Uint8Array;
  }

  fillHeader(text: string): string {
    const encoded = /^Basic ([A-Za-z0-9+/=]+)$/i.exec(text)?.[1];
    if (!encoded) return this.fill(text);
    const plain = Buffer.from(encoded, 'base64').toString();
    return hasSecret(plain) ? `Basic ${Buffer.from(this.fill(plain)).toString('base64')}` : text;
  }

  fillUrl(text: string): string {
    if (!hasSecret(text)) return text;
    const whole = this.#fillStart(text);
    const mark = whole.indexOf('?');
    const path = mark < 0 ? whole : whole.slice(0, mark);
    const query = mark < 0 ? '' : whole.slice(mark);
    return (
      fillSecrets(path, (name) => inPath(this.value(name))) +
      fillSecrets(query, (name) => encodeURIComponent(this.value(name)))
    );
  }

  fillCommand(text: string): string {
    if (!hasSecret(text)) return text;
    let command = text;
    for (const name of this.#allowed) {
      const marker = markSecret(name);
      for (const word of [`'${marker}'`, `"${marker}"`, marker])
        command = command.replaceAll(word, () => quote(this.value(name)));
    }
    return this.fill(command);
  }

  fillJson(value: unknown): unknown {
    if (typeof value === 'string') return this.fill(value);
    if (value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map((entry) => this.fillJson(entry));
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, this.fillJson(entry)]));
  }

  #fillStart(text: string): string {
    for (const name of this.#allowed) {
      const marker = markSecret(name);
      if (text.startsWith(marker)) return this.value(name) + text.slice(marker.length);
    }
    return text;
  }
}

export const fillTemplate = (text: string, fields: Record<string, string>): string =>
  text.replace(/\{(\w+)\}/g, (_whole, name: string) => fields[name] ?? '');

export const fillTemplates = (templates: Record<string, string> = {}, fields: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(templates)
      .filter(([, text]) => [...text.matchAll(/\{(\w+)\}/g)].every(([, name]) => fields[name!]))
      .map(([name, text]) => [name, fillTemplate(text, fields)]),
  );
