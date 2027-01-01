import { randomUUID } from 'node:crypto';
import type { Query, RequestOptions } from '@labstead/sdk';
import { fillSecrets, HostError } from '@labstead/sdk/runtime';
import type { Vault } from '../secrets/vault.ts';

export type Headers = Record<string, string>;
export interface Body {
  data: Uint8Array;
  type?: string;
}

export const lower = (headers: Record<string, unknown> = {}): Headers =>
  Object.fromEntries(
    Object.entries(headers).flatMap(([name, value]) =>
      value === undefined || value === null ? [] : [[name.toLowerCase(), `${value}`]],
    ),
  );

const clean = (text: string) => text.replace(/["\r\n]/g, '_');

function multipart({ files = {}, form = {} }: RequestOptions, vault: Vault): Body {
  const edge = `labstead-${randomUUID()}`;
  const parts: Uint8Array[] = [];
  const add = (head: string, data: Uint8Array) =>
    parts.push(Buffer.from(`--${edge}\r\nContent-Disposition: form-data; ${head}\r\n\r\n`), data, Buffer.from('\r\n'));
  for (const [name, value] of Object.entries(form)) add(`name="${clean(name)}"`, Buffer.from(vault.fill(`${value}`)));
  for (const [name, file] of Object.entries(files)) {
    const head = `name="${clean(name)}"; filename="${clean(file.name)}"`;
    add(
      `${head}\r\nContent-Type: ${clean(file.type ?? 'application/octet-stream')}`,
      Buffer.from(file.data as Uint8Array),
    );
  }
  parts.push(Buffer.from(`--${edge}--\r\n`));
  return { data: Buffer.concat(parts), type: `multipart/form-data; boundary=${edge}` };
}

const formType = 'application/x-www-form-urlencoded';

export function buildBody(options: RequestOptions, headers: Headers, vault: Vault): Body | undefined {
  if (options.files) return multipart(options, vault);
  if (options.form) {
    const pairs = Object.entries(options.form).map(
      ([name, value]) => [name, vault.fill(`${value}`)] as [string, string],
    );
    return { data: Buffer.from(new URLSearchParams(pairs).toString()), type: formType };
  }
  if (options.json !== undefined) {
    return { data: Buffer.from(JSON.stringify(vault.fillJson(options.json))), type: 'application/json' };
  }
  const { body } = options;
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string' && headers['content-type']?.startsWith(formType)) {
    return { data: Buffer.from(fillSecrets(body, (name) => encodeURIComponent(vault.value(name)))) };
  }
  if (typeof body !== 'string' && !(body instanceof Uint8Array))
    throw new HostError('input', 'A body is text or bytes');
  return { data: Buffer.from(vault.fillBytes(body) as Uint8Array) };
}

export function addQuery(url: URL, query: Query | undefined, vault: Vault): void {
  for (const [name, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null) continue;
    for (const entry of Array.isArray(value) ? value : [value]) url.searchParams.append(name, vault.fill(`${entry}`));
  }
}
