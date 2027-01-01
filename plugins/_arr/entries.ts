import { HostError, HttpError } from '@labstead/sdk';
import type { Any, Row } from './api.ts';

const marks = /["{}[\]]/g;

export async function* splitEntries(chunks: AsyncIterable<Uint8Array>): AsyncGenerator<Row> {
  const decoder = new TextDecoder();
  let rest = '';
  let depth = 0;
  let quoted = false;
  let start = -1;
  let at = 0;
  let opened = false;
  for await (const chunk of chunks) {
    rest += decoder.decode(chunk, { stream: true });
    if (!opened && rest.trim()) {
      if (!rest.trimStart().startsWith('[')) throw new HostError('answer');
      opened = true;
    }
    while (at < rest.length) {
      if (quoted) {
        const end = rest.indexOf('"', at);
        if (end < 0) break;
        let slashes = 0;
        while (rest[end - 1 - slashes] === '\\') slashes++;
        at = end + 1;
        quoted = slashes % 2 === 1;
        continue;
      }
      marks.lastIndex = at;
      const found = marks.exec(rest);
      if (!found) break;
      at = found.index + 1;
      const [mark] = found;
      if (mark === '"') quoted = true;
      else if (mark === '{' || mark === '[') {
        depth++;
        if (depth === 2) start = found.index;
      } else {
        depth--;
        if (depth === 1) {
          yield JSON.parse(rest.slice(start, at)) as Row;
          start = -1;
        }
      }
    }
    const kept = start < 0 ? rest.length : start;
    rest = rest.slice(kept);
    if (start >= 0) start = 0;
    at = rest.length;
  }
  if (!opened || depth !== 0) throw new HostError('answer');
}

export async function readEntries<T>(lab: Any, path: string, pick: (row: Row) => T): Promise<T[]> {
  const answer = await lab.fetch(path, { timeout: '2m' });
  if (!answer.ok) throw new HttpError(answer.status);
  const list: T[] = [];
  for await (const row of splitEntries(answer.chunks())) list.push(pick(row));
  return list;
}
