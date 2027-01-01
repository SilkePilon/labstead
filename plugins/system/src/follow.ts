import type { Progress, ReadLine } from './driver.ts';
import type { Output } from './output.ts';

export interface Followed {
  code: number | 'lost';
  errors: string[];
  kept: string[];
  broke: string[];
  reboot: boolean;
}
export interface Watching {
  seen: number;
  result: Followed;
}
export const nothingSeen = (): Watching => ({
  seen: 0,
  result: { code: 'lost', errors: [], kept: [], broke: [], reboot: false },
});

const clean = (line: string) => {
  const last = line.replace(/\r$/, '').split('\r').at(-1)!;
  return last
    .split('\u001b')
    .map((piece, at) => (at === 0 ? piece : piece.replace(/^\[[0-9;?]*[A-Za-z]/, '')))
    .join('');
};

export async function readJob(
  batches: AsyncIterable<string[]>,
  readLine: ReadLine | undefined,
  watching: Watching,
  tell: (progress: Progress) => void,
  output?: Output,
): Promise<boolean> {
  const { result } = watching;
  const print = (text: string, level?: 'warn' | 'error') => output?.add(text, watching.seen, level);
  for await (const batch of batches) {
    for (const raw of batch) {
      const line = clean(raw);
      const [, word, rest = ''] = /^@(ended|lost|step|kept|broke|reboot|error)(?: (.*))?$/.exec(line) ?? [];
      if (word === 'ended' || word === 'lost') {
        result.code = word === 'lost' ? 'lost' : Number(rest);
        await output?.flush(true);
        return true;
      }
      watching.seen++;
      if (word === 'step') tell({ step: rest });
      else if (word === 'kept') {
        result.kept.push(rest);
        print(`Configuration file kept, new version: ${rest}`, 'warn');
      } else if (word === 'broke') {
        result.broke.push(rest);
        print(`Service failed: ${rest}`, 'error');
      } else if (word === 'reboot') result.reboot = true;
      else if (word === 'error') {
        result.errors.push(rest);
        print(rest, 'error');
      } else {
        const progress = readLine?.(line);
        if (progress?.step) await output?.flush();
        if (progress?.error) result.errors.push(progress.error);
        else if (progress) tell(progress);
        print(line);
      }
    }
    await output?.flush();
  }
  return false;
}
