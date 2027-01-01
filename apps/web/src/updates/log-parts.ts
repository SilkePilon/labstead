import type { TaskLine } from '@labstead/protocol';

export interface Block {
  key: number;
  part?: string;
  time: number;
  left: number;
  lines: readonly TaskLine[];
}
const MOST = 100;

export function blocksOf(lines: readonly TaskLine[]): Block[] {
  const blocks: Block[] = [];
  let part: string | undefined;
  let last = 0;
  let open: TaskLine[] = [];
  for (const line of lines) {
    const fresh = line.part !== undefined && line.part !== part;
    const left = line.at - last - 1;
    if (fresh) part = line.part;
    if (fresh || left > 0 || open.length >= MOST || blocks.length === 0) {
      open = [];
      blocks.push({ key: line.at, time: line.time, left, lines: open, ...(fresh && part && { part }) });
    }
    open.push(line);
    last = line.at;
  }
  return blocks;
}

export function reasonAt(lines: readonly TaskLine[], why: string | undefined): number | undefined {
  const named = why ? lines.findLast(({ level, text }) => level === 'error' && why.includes(text)) : undefined;
  return (named ?? lines.findLast(({ level }) => level === 'error') ?? lines.at(-1))?.at;
}

export const textOf = (blocks: readonly Block[]) =>
  blocks
    .flatMap(({ part, left, lines }) => [
      ...(left > 0 ? [`[${left} lines left out]`] : []),
      ...(part ? [`== ${part}`] : []),
      ...lines.map(({ text }) => text),
    ])
    .join('\n');
