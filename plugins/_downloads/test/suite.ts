import { readFile } from 'node:fs/promises';
import { openPlugin, type Sent } from '@labstead/kit/test';

export type Row = Record<string, any>;
export const HOUR = 3_600_000;

export async function recorded(plugin: string): Promise<Record<string, Row>> {
  const file = new URL(`../../${plugin}/test/fixtures/${plugin}.json`, import.meta.url);
  return (JSON.parse(await readFile(file, 'utf8')) as { answers: Record<string, Row> }).answers;
}

export const openClient = (plugin: string, answers: Row, fields: Record<string, string>, more: Row = {}) =>
  openPlugin(new URL(`../../${plugin}/`, import.meta.url), { answers, fields, ...more });

export const bodyOf = (sent: Sent): Row =>
  typeof sent.body === 'string' ? Object.fromEntries(new URLSearchParams(sent.body)) : (sent.body as Row);

export const handledBy = (id: string, problem?: string) => ({
  download: [
    { kind: 'download', id: 'x', name: 'X', problem, from: [{ plugin: 'radarr', connection: 'radarr', id }], seen: 1 },
  ],
});
