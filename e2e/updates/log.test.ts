import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Past, TaskLines } from '../../packages/protocol/src/index.ts';
import { whyIdle } from './lab.ts';
import { imageOf, publish } from './registry.ts';
import { UpdatesSite } from './site.ts';
import { appOf, clear, nameOf, stack } from './stacks.ts';

const idle = await whyIdle('docker');
describe.skipIf(idle)(`the log of an update on Docker${idle && `. ${idle}`}`, () => {
  const site = new UpdatesSite({ plugins: ['docker'], verify: 4000 });
  const names = ['log-good', 'log-bad'];
  const read = async ({ log }: Past) =>
    (await site.owner.call('tasks.log', { id: log!.id, after: 0, limit: 6000 })) as TaskLines;

  beforeAll(async () => {
    await clear(...names);
    await Promise.all([
      publish('log-good', '1.0.0').then(() => publish('log-good', '1.0.1')),
      publish('log-bad', '1.0.0').then(() => publish('log-bad', '1.0.1', { fails: true })),
    ]);
    for (const name of names) await stack(name, { [name]: { image: imageOf(name, '1.0.0') } });
    await site.open();
    await site.connected('docker');
  });
  afterAll(async () => {
    await site.close();
    await clear(...names);
  });
  const update = async (name: string) => {
    const id = await appOf(site, name);
    await site.check(id);
    await site.offer(id, '1.0.1');
    await site.install({ ids: [id], when: 'now' });
    return (await site.ended(id))[0]!;
  };

  it('has the real steps of the engine, and is still there after a restart', async () => {
    const done = await update('log-good');
    const { lines } = await read(done);
    const text = lines.map((line) => line.text);
    expect(text).toContainEqual(expect.stringContaining('1.0.1: Pulling from'));
    expect(text).toContainEqual(expect.stringMatching(/^Digest: sha256:/));
    expect(text).toContainEqual(expect.stringMatching(new RegExp(`Container ${nameOf('log-good')}\\s+Started`)));
    const shown = lines.map(({ part, text: one }) => `${part ?? ''}\t${one}`).join('\n');
    expect(
      lines.flatMap(({ part }) => part ?? []),
      shown,
    ).toEqual(['File changed', 'Downloaded', 'Started', 'Verified']);
    await site.stop();
    await site.again();
    const [kept] = await site.past(done.target.id);
    expect((await read(kept!)).lines.slice(0, lines.length)).toEqual(lines);
  });

  it('has the words of a container that does not start, the reason and the way back', async () => {
    const done = await update('log-bad');
    expect(done.state).toBe('rolledBack');
    const { lines } = await read(done);
    expect(lines).toContainEqual(
      expect.objectContaining({ text: expect.stringContaining('cannot read the configuration') }),
    );
    expect(lines.findLast(({ level }) => level === 'error')!.text).toContain('exit code 1');
  });
});
