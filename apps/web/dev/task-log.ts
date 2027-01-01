import type { LineLevel, TaskLine } from '@labstead/protocol';

const KEPT = { first: 1000, last: 4000 };
const levelOf = (text: string): LineLevel | undefined =>
  /^E:|\bERROR\b/.test(text) ? 'error' : /^W:|\bWARNING\b/.test(text) ? 'warn' : undefined;

export type Lines = ReturnType<typeof createTaskLog>;
export function createTaskLog() {
  const logs = new Map<string, TaskLine[]>();
  const about = (id: string | undefined) => {
    const lines = id === undefined ? undefined : logs.get(id);
    return lines?.length ? { id: id!, lines: lines.length, last: lines.at(-1)!.text } : undefined;
  };
  return {
    about,
    add(id: string, part: string, text: readonly string[], time = Date.now()) {
      const lines = logs.get(id) ?? [];
      logs.set(id, lines);
      for (const one of text) {
        const level = levelOf(one);
        lines.push({ at: lines.length + 1, time, text: one, part, ...(level && { level }) });
      }
    },
    read({ id, after = 0, limit = 2000 }: { id: string; after?: number; limit?: number }) {
      const lines = logs.get(id) ?? [];
      const total = lines.length;
      const kept = lines.filter(({ at }) => at > after && (at <= KEPT.first || at > total - KEPT.last)).slice(0, limit);
      let part: string | undefined;
      const shown = kept.map(({ part: own, ...line }) => {
        const same = own === part;
        part = own;
        return same ? line : { ...line, part: own };
      });
      return { lines: shown, total };
    },
  };
}
