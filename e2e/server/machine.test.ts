import { expect, it } from 'vitest';
import { withLab } from './setup.ts';

await withLab(
  'machine',
  async () => {},
  (home) => {
    it('tells once that a machine is gone, and that it is back', async () => {
      const { site, cable } = home;
      let view = await site.look(['issues', 'connections', 'items:machine', 'items:app', 'items:platform']);
      await site.until('machine', () => view.list('items:machine').find(({ state }) => state === 'online'));
      const before = view.list('items:app').length;
      cable.cut();
      await site.until(
        'failed connection',
        () => view.list('connections').find(({ plugin, state }) => plugin === 'docker' && state !== 'connected'),
        60_000,
      );
      const issue = await site.until(
        'issue',
        () => view.list('issues').find(({ kind }) => kind === 'connection'),
        170_000,
      );
      expect(issue).toMatchObject({ title: 'Docker on mini is not connected', tone: 'bad', why: expect.any(String) });
      expect(view.list('items:app')).toHaveLength(before);
      expect(view.list('issues').filter(({ rule }) => rule === 'check.down')).toEqual([]);
      await site.until(
        'message',
        () => site.messages.some(({ text, title }) => `${title} ${text}`.includes(String(issue.title))),
        90_000,
      );
      cable.plug();
      view.stop();
      await new Promise((done) => setTimeout(done, 3000));
      view = await site.look(['issues', 'connections']);
      await site.until('open issue', () => view.list('issues').length > 0);
      await site.until('end of the issue', () => !view.list('issues').some(({ id }) => id === issue.id), 120_000);
      await site.until(
        'message that it is back',
        () => site.messages.some(({ text, title }) => `${title} ${text}`.includes('Docker on mini is connected again')),
        90_000,
      );
      view.stop();
    }, 300_000);
  },
);
