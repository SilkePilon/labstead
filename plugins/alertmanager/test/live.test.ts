import { expect, it } from 'vitest';
import { openLive } from '../../_notify/test/live.ts';

const address = process.env.ALERTMANAGER_URL;
const folder = new URL('..', import.meta.url);

it.skipIf(!address)(
  'reads, mutes and unmutes alerts of a real server',
  async () => {
    const labels = { alertname: 'DiskAlmostFull', severity: 'critical', instance: `nas-${Date.now()}` };
    const body = JSON.stringify([
      { labels, annotations: { summary: 'Disk of nas is 95% full' } },
      { labels: { ...labels, alertname: 'Watchdog', severity: 'none' } },
    ]);
    await fetch(`${address}/api/v2/alerts`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    await using plugin = await openLive(folder, { address: address! });
    expect(await plugin.test()).toMatchObject({ name: 'Alertmanager', version: expect.stringMatching(/^\d/) });
    const read = async () => {
      const { items, problems, error } = await plugin.stage.collect('alerts');
      expect([error, problems]).toEqual([undefined, []]);
      return (items.issue as { why?: string; id: string; mutedUntil?: number }[]).filter(
        ({ why }) => why === labels.instance,
      );
    };
    const [issue, ...rest] = await read();
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ name: 'Disk of nas is 95% full', level: 'bad' });
    await plugin.stage.act('mute', issue!.id, { time: 3_600_000 });
    await expect.poll(async () => (await read())[0]?.mutedUntil ?? 0, { timeout: 8000 }).toBeGreaterThan(Date.now());
    await plugin.stage.act('unmute', issue!.id);
    await expect.poll(async () => (await read())[0]?.mutedUntil, { timeout: 8000 }).toBeUndefined();
  },
  30_000,
);
