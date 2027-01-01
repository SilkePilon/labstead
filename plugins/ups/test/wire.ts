import type { Pipe } from '@labstead/sdk';

const bytes = (text: string) => new TextEncoder().encode(text);

export const counted = (...lines: string[]): Uint8Array =>
  new Uint8Array([
    ...lines.flatMap((line) => {
      const body = bytes(`${line}\n`);
      return [body.length >> 8, body.length & 255, ...body];
    }),
    0,
    0,
  ]);

export function nutServer(answers: Record<string, string>) {
  const sent: string[] = [];
  const open = async (): Promise<Pipe> => {
    const ready: string[] = [];
    let wake = () => {};
    let closed = false;
    return {
      send: async (data) => {
        for (const line of String(data).split('\n').filter(Boolean)) {
          sent.push(line);
          ready.push(answers[line] ?? 'ERR UNKNOWN-COMMAND\n');
        }
        wake();
      },
      end: async () => {},
      close: () => {
        closed = true;
        wake();
      },
      async *[Symbol.asyncIterator]() {
        while (!closed) {
          const next = ready.shift();
          if (next !== undefined) yield bytes(next);
          else
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
        }
      },
    };
  };
  return { open, sent };
}

export const list = (query: string, ...rows: string[]) =>
  [`BEGIN LIST ${query}`, ...rows, `END LIST ${query}`, ''].join('\n');
