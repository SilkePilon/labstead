import { expect, test } from 'vitest';
import { apt } from '../src/drivers/apt.ts';
import { nothingSeen, readJob } from '../src/follow.ts';
import { type Batch, Output, Relay } from '../src/output.ts';

const keeping = (values = new Map<string, unknown>()) => ({
  values,
  keep: {
    get: async <T>(key: string) => values.get(key) as T | undefined,
    set: async (key: string, value: unknown) => void values.set(key, value),
    delete: async (key: string) => void values.delete(key),
  },
});
const listener = () => {
  const lines: string[] = [];
  return { lines, print: (text: string) => void lines.push(...text.split('\n')) };
};
async function* batches(...chunks: string[]) {
  for (const chunk of chunks) yield chunk.split('\n').filter(Boolean);
}

test('prints what the package manager says, without its own protocol', async () => {
  const sent: Batch[] = [];
  const output = new Output(apt.words, async (batch) => void sent.push(batch));
  const ended = await readJob(
    batches(
      '@step Downloading…\nGet:1 http://deb.example/debian curl 8.18.0\ndlstatus:1:20:Retrieving\n',
      'pmstatus:curl:30.5:Preparing curl (amd64)\npmstatus:libc6:amd64:31:Unpacking libc6 (amd64)\npmerror:web:40:cannot start\n@kept /etc/web.conf.dpkg-dist\n@ended 0',
    ),
    apt.progress!(),
    nothingSeen(),
    () => {},
    output,
  );
  expect(ended).toBe(true);
  expect(sent.flatMap(({ text, level }) => text.split('\n').map((line) => [line, level]))).toEqual([
    ['Get:1 http://deb.example/debian curl 8.18.0', undefined],
    ['Unpacking libc6 (amd64)', undefined],
    ['E: cannot start', undefined],
    ['Configuration file kept, new version: /etc/web.conf.dpkg-dist', 'warn'],
  ]);
});

test('keeps the last line of a counting download', async () => {
  const sent: string[] = [];
  const output = new Output(undefined, async ({ text }) => void sent.push(text));
  for (const line of ['Receiving 10% 1 MB', 'Receiving 60% 6 MB']) output.add(line, 1);
  await output.flush();
  output.add('Receiving 100% 9 MB', 2);
  output.add('Deploying', 3);
  await output.flush(true);
  expect(sent).toEqual(['Receiving 100% 9 MB\nDeploying']);
});

test('continues after a restart without a line twice, and keeps lines until somebody listens', async () => {
  const { keep, values } = keeping();
  const first = new Relay({ keep } as never, 'mini');
  await first.follow('apt-1');
  const one = listener();
  await first.join(one);
  await first.send({ text: 'a', until: 1 });
  await first.send({ text: 'b', until: 2 });

  const second = new Relay({ keep } as never, 'mini');
  await second.follow('apt-1');
  for (const [at, text] of ['a', 'b', 'c'].entries()) await second.send({ text, until: at + 1 });
  const two = listener();
  await second.join(two);
  await second.send({ text: 'd', until: 4 });
  expect([...one.lines, ...two.lines]).toEqual(['a', 'b', 'c', 'd']);
  await second.end();
  expect(values.size).toBe(0);
});
