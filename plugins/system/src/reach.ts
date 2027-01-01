import type { Lab, RunOptions, RunResult } from '@labstead/sdk';

export type Reach = Pick<Lab, 'run' | 'stream' | 'signal'>;
export const codeOf = (error: unknown) => (error as { code?: string } | undefined)?.code;
const isRefused = (error: unknown) => codeOf(error) === 'denied' || codeOf(error) === 'login';
const plain = new Set<string>();

export async function runScript(lab: Reach, id: string, input: string, options: RunOptions = {}): Promise<RunResult> {
  if (!plain.has(id)) {
    try {
      return await lab.run(id, 'sh', { ...options, input, root: true });
    } catch (error) {
      if (!isRefused(error)) throw error;
      plain.add(id);
    }
  }
  return lab.run(id, 'sh', { ...options, input });
}

export async function* streamScript(lab: Reach, id: string, input: string): AsyncGenerator<string[]> {
  let rest = '';
  for await (const chunk of lab.stream(id, 'sh', { input, root: !plain.has(id) })) {
    if (!('out' in chunk)) continue;
    const lines = (rest + chunk.out).split('\n');
    rest = lines.pop()!;
    yield lines;
  }
  if (rest) yield [rest];
}

export const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;
export const isGone = (error: unknown) =>
  ['connect', 'timeout', 'refused', 'name', 'stopped'].includes(codeOf(error) ?? '');
