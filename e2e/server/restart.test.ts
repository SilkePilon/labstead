import { expect, it } from 'vitest';
import { withLab } from './setup.ts';

await withLab(
  'restart',
  async (apps) => {
    await apps.run('crash', 'echo "FATAL no database"; exit 1', ['--restart', 'always']);
  },
  (home) => {
    it('keeps names, history, issues and the sign-in over a restart and a power cut', async () => {
      const { site, apps } = home;
      const id = apps.nameOf('crash');
      let view = await site.look(['issues', 'items:app', 'items:check']);
      const issue = await site.until('issue', () => view.list('issues').find(({ on }) => on === id), 130_000);
      const names = view
        .list('items:app')
        .map((app) => app.id)
        .sort();
      const checks = view
        .list('items:check')
        .map((check) => check.id)
        .sort();
      expect(checks.length).toBeGreaterThan(5);
      await site.until('message', () => site.messages.length > 0, 90_000);
      const told = site.messages.length;
      view.stop();

      const points = async (until: number) => {
        const of = [{ kind: 'app', id: 'jellyfin', field: 'memory' }];
        const [series] = await site.owner.call('series.read', { of, from: Date.now() - 600_000, points: 20 });
        return series!.points.filter(([time, value]) => value !== null && time < until).length;
      };
      expect(await points(Date.now())).toBeGreaterThan(0);
      for (const signal of ['SIGTERM', 'SIGKILL'] as const) {
        const before = Date.now();
        const kept = await points(before);
        await site.stop(signal);
        await site.start();
        view = await site.look(['issues', 'items:app', 'items:check']);
        await site.until(
          `apps after ${signal}`,
          () => names.every((name) => view.list('items:app').some((app) => app.id === name)),
          60_000,
        );
        expect(
          view
            .list('items:app')
            .map((app) => app.id)
            .sort(),
        ).toEqual(names);
        expect(view.list('issues').find(({ on }) => on === id)).toMatchObject({ id: issue.id, since: issue.since });
        if (signal === 'SIGTERM') expect(await points(before)).toBeGreaterThanOrEqual(kept);
        view.stop();
      }
      expect(await points(Date.now())).toBeGreaterThan(0);
      expect(site.messages.slice(told).filter(({ title }) => title === issue.title)).toEqual([]);
    });
  },
);
