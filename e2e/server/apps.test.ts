import { expect, it } from 'vitest';
import { onHost } from './lab.ts';
import { withLab } from './setup.ts';

const PORT = 18_511;
const loud = `mkdir /w; echo hi > /w/index.html; httpd -p 80 -h /w; i=0
while true; do i=$((i+1)); echo "$(date -u +%FT%TZ) ERROR job $i failed: connection to 10.0.0.$i refused"; echo "tick $i"; sleep 2; done`;

await withLab(
  'apps',
  async (apps) => {
    await apps.run('web', loud, ['-p', `${PORT}:80`, '--restart', 'always']);
    await apps.run('crash', 'echo "FATAL cannot open /config/app.yaml"; exit 3', ['--restart', 'always']);
    await apps.run('stop', 'trap "exit 0" TERM; while true; do sleep 1; done');
  },
  (home) => {
    it('goes from a container to items, checks, history, errors, issues and a message', async () => {
      const { site, apps, lab } = home;
      const { owner } = site;
      const view = await site.look([
        'issues',
        'items:app',
        'items:check',
        'items:logError',
        'items:machine',
        'items:event',
      ]);
      const own = (topic: string, name: string) =>
        view.list(topic).find((one) => one.id === apps.nameOf(name) || one.app === apps.nameOf(name));

      const web = await site.until('web app with an address', () => {
        const found = own('items:app', 'web');
        return found?.addresses ? found : undefined;
      });
      expect(web).toMatchObject({ state: 'running', addresses: [`${lab.address}:${PORT}`], machines: ['mini'] });
      expect(await site.until('crashing app', () => own('items:app', 'crash'))).toMatchObject({
        restarts: expect.any(Number),
      });

      const check = await site.until('check', () => own('items:check', 'web'), 45_000);
      expect(check).toMatchObject({ state: 'running', up: 100, type: 'http', target: `http://${lab.address}:${PORT}` });

      const error = await site.until('log error', () => own('items:logError', 'web'), 60_000);
      expect(error).toMatchObject({
        name: expect.stringMatching(/^job \d+ failed: connection to 10\.0\.0\.\d+ refused$/),
        level: 'error',
      });
      expect(error.count).toBeGreaterThan(3);
      expect(view.list('items:logError').filter(({ app }) => app === web.id)).toHaveLength(1);

      const task = await owner.call('actions.run', { action: 'stop', kind: 'app', id: apps.nameOf('stop'), input: {} });
      expect(task.state).not.toBe('failed');
      await site.until('stopped app', () => own('items:app', 'stop')?.state === 'stopped');

      const issue = await site.until('issue of the crashing app', () => own('issues', 'crash'), 110_000);
      expect(issue).toMatchObject({
        rule: 'app.down',
        tone: 'bad',
        title: 'Labstead chain apps crash is down',
        fix: { action: 'restart', label: 'Restart' },
      });
      expect(own('issues', 'stop')).toBeUndefined();
      expect(own('issues', 'web')).toBeUndefined();
      const message = await site.until(
        'message',
        () => site.messages.find(({ title, text }) => `${title} ${text}`.includes(String(issue.title))),
        80_000,
      );
      expect(message.text).not.toContain('{');

      const [series] = await owner.call('series.read', {
        of: [{ kind: 'check', id: String(check.id), field: 'up' }],
        from: Date.now() - 600_000,
        points: 20,
      });
      expect(series!.points.at(-1)![1]).toBe(100);
      const logs = await (await owner.fetch(`/api/logs?kind=app&id=${web.id}&level=error&lines=5`)).text();
      expect(logs.match(/"level":"error"/g)).toHaveLength(5);
      expect(logs).toContain('event: end');
      view.stop();
    });

    it('follows the logs while an app writes', async () => {
      const { site, apps } = home;
      const stopper = new AbortController();
      const answer = await site.owner.fetch(`/api/logs?kind=app&id=${apps.nameOf('web')}&follow=1&lines=3`, {
        signal: stopper.signal,
      });
      let text = '';
      const reader = answer.body!.pipeThrough(new TextDecoderStream()).getReader();
      const late = Date.now() + 20_000;
      while ((text.match(/"text":"tick/g)?.length ?? 0) < 5 && Date.now() < late)
        text += (await reader.read()).value ?? '';
      stopper.abort();
      const ticks = [...text.matchAll(/"text":"tick (\d+)"/g)].map(([, tick]) => Number(tick));
      expect(ticks.length).toBeGreaterThanOrEqual(5);
      expect(ticks).toEqual(ticks.map((_, i) => ticks[0]! + i));
    });

    it('notices at once that a container was removed by hand', async () => {
      const { site, apps } = home;
      const view = await site.look(['items:app', 'items:check']);
      await onHost('rm', '-f', apps.nameOf('web'));
      await site.until('removal', () => !view.list('items:app').some(({ id }) => id === apps.nameOf('web')), 90_000);
      await site.until(
        'end of the check',
        () => !view.list('items:check').some(({ app }) => app === apps.nameOf('web')),
        90_000,
      );
      view.stop();
    });
  },
);
