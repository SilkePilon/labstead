import { RawJson, type Value } from '@labstead/sandbox';
import { faults, HostError, HttpError } from '@labstead/sdk/runtime';
import { asFault } from '../faults.ts';
import { type Allowance, LARGEST_ANSWER } from '../limits.ts';
import type { Work } from '../work.ts';
import type { Reply } from './exchange.ts';

const MB = 2 ** 20;
const SURE_JSON = 2 * MB;
const TEXT_IN_ERROR = 2000;

export async function collect({ body, headers, url }: Reply, allowance: Allowance): Promise<Buffer> {
  const tooLarge = () => new HostError('large', `The answer is larger than ${LARGEST_ANSWER / MB} MB`);
  if (Number(headers['content-length'] ?? 0) > LARGEST_ANSWER) {
    body.destroy();
    throw tooLarge();
  }
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of body as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > LARGEST_ANSWER) throw tooLarge();
      chunks.push(chunk);
    }
  } catch (error) {
    throw asFault(error, url.host);
  }
  await allowance.spend(size);
  return chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, size);
}

function decode(bytes: Buffer, type: string): string {
  const charset = /charset="?([\w-]+)/i.exec(type)?.[1]?.toLowerCase() ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return bytes.toString();
  }
}

function isJson(text: string, type: string): boolean {
  const named = /[/+]json/i.test(type);
  if (!named && !/^\s*[[{]/.test(text)) return false;
  if (named && text.length > SURE_JSON) return true;
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function findMessage(value: unknown, depth = 0): string | undefined {
  if (typeof value === 'string') return value;
  if (value === null || typeof value !== 'object' || depth > 2) return undefined;
  const fields = value as Record<string, unknown>;
  for (const name of [
    'message',
    'Message',
    'error_description',
    'error',
    'errorMessage',
    'detail',
    'title',
    'errors',
    '0',
  ]) {
    const found = Object.hasOwn(fields, name) ? findMessage(fields[name], depth + 1) : undefined;
    if (found) return found;
  }
  return undefined;
}

export function refusal(status: number, text: string, where: string): HttpError {
  const plain = new HttpError(status);
  let found: string | undefined;
  try {
    found = findMessage(JSON.parse(text));
  } catch {
    if (!/^\s*</.test(text)) found = text;
  }
  const said = found?.replace(/\s+/g, ' ').trim().slice(0, 300);
  const message = said ? `${where}: ${said}` : plain.code === 'login' ? faults.login : `${where}: ${plain.message}`;
  return new HttpError(status, message, text.slice(0, TEXT_IN_ERROR));
}

export const isFine = (status: number, ok: number[] | undefined) =>
  (status >= 200 && status < 300) || (ok?.includes(status) ?? false);

export async function readText(reply: Reply, { allowance, redactor }: Work): Promise<string> {
  const bytes = redactor.bytes(await collect(reply, allowance));
  return decode(bytes, reply.headers['content-type'] ?? '');
}

export async function readValue(reply: Reply, work: Work): Promise<Value> {
  const text = await readText(reply, work);
  if (text.length === 0) return null;
  return isJson(text, reply.headers['content-type'] ?? '') ? new RawJson(text) : text;
}
