import { readFile } from 'node:fs/promises';
import { type Answers, Chunks, Reply, Series } from './answers.ts';

interface Written {
  $status?: number;
  $headers?: Record<string, string>;
  $body?: unknown;
  $chunks?: unknown[];
  $base64?: string;
  $list?: unknown[];
}
export interface FixtureFile {
  about: string;
  calls: Record<string, unknown>;
}

const isWritten = (value: unknown): value is Written =>
  typeof value === 'object' && value !== null && Object.keys(value).some((key) => key.startsWith('$'));

export function readAnswer(value: unknown): unknown {
  if (!isWritten(value)) return value;
  if (value.$base64 !== undefined) return new Uint8Array(Buffer.from(value.$base64, 'base64'));
  if (value.$chunks !== undefined) return new Chunks(value.$chunks.map(readAnswer) as Chunks['parts']);
  if (value.$status !== undefined) return new Reply(value.$status, readAnswer(value.$body ?? ''), value.$headers ?? {});
  return value;
}

export function writeAnswer(value: unknown): unknown {
  if (value instanceof Uint8Array) {
    const text = Buffer.from(value).toString('utf8');
    return Buffer.from(text, 'utf8').equals(Buffer.from(value))
      ? text
      : { $base64: Buffer.from(value).toString('base64') };
  }
  if (value instanceof Chunks) return { $chunks: value.parts.map(writeAnswer) };
  if (value instanceof Reply) {
    const headers = Object.keys(value.headers).length > 0 ? { $headers: value.headers } : {};
    return { $status: value.status, ...headers, $body: writeAnswer(value.body) };
  }
  return value ?? null;
}

export async function fixture(path: string | URL): Promise<Answers> {
  const { calls } = JSON.parse(await readFile(path, 'utf8')) as FixtureFile;
  const answers = Object.entries(calls).map(([key, value]) => {
    const list = isWritten(value) ? value.$list : undefined;
    return [key, list ? new Series(list.map(readAnswer)) : readAnswer(value)];
  });
  return Object.fromEntries(answers) as Answers;
}
