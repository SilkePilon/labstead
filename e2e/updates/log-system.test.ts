import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TaskLines } from '../../packages/protocol/src/index.ts';
import { readLab, whyIdle } from './lab.ts';
import { UpdatesSite } from './site.ts';

const NAME = process.env.UPDATES_MACHINE ?? 'debian-12';
const place = readLab().os?.machines[NAME];
const idle =
  (await whyIdle('os')) ||
  (place ? '' : `Start the machine with "lab/lab up os --with ${NAME}" and run this test again`);

describe.skipIf(idle)(`the log of a package update${idle && `. ${idle}`}`, () => {
  const site = new UpdatesSite({ plugins: ['ssh', 'system'], verify: 4000 });
  beforeAll(() => site.open());
  afterAll(() => site.close());

  it('has the output of the package manager once, also when the site restarts halfway', async () => {
    const { username, privateKey } = readLab().os!;
    await site.owner.call('plugins.turn', { id: 'system', on: true });
    await site.owner.call('plugins.settings', { id: 'system', settings: { reboot: false } });
    const key = readFileSync(privateKey, 'utf8');
    await site.connect('ssh', { address: `${place!.address}:${place!.port}`, user: username, key }, NAME);
    const packages = () =>
      (site.view.list('waiting') as { id: string; type?: string; target?: { id: string } }[]).find(
        ({ type }) => type === 'packages',
      );
    const offer = await site.until('packages', packages, 120_000);
    await site.install({ ids: [offer.id], when: 'now' });
    const logOf = () => site.waiting(offer.id)?.log;
    await site.until('lines', () => (logOf()?.lines ?? 0) > 5, 120_000);
    await site.stop();
    await site.again();
    const [done] = await site.ended(offer.target!.id, 1, 200_000);
    expect(done).toMatchObject({ state: 'installed' });
    const { lines } = (await site.owner.call('tasks.log', {
      id: done!.log!.id,
      after: 0,
      limit: 6000,
    })) as TaskLines;
    const text = lines.map((line) => line.text);
    if (process.env.UPDATES_SHOW) console.log(text.join('\n'));
    const setUp = text.filter((line) => /^(?:Unpacking|\(\d+\/\d+\) Upgrading) /.test(line));
    expect(setUp.length).toBeGreaterThan(3);
    expect(new Set(setUp).size).toBe(setUp.length);
    expect(text.some((line) => /^(?:dlstatus|pmstatus|@)/.test(line))).toBe(false);
  });
});
