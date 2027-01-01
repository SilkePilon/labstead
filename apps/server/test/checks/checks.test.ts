import type { Item } from '@labstead/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChecks } from '../../src/checks/index.ts';
import type { Answer, Target } from '../../src/checks/probe.ts';
import { textOf } from '../../src/checks/target.ts';
import { fakeCore } from '../fake-core.ts';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const START = Date.UTC(2026, 10, 3, 12);
const up: Answer = { ok: true, time: 12.34, status: 200 };
const broken: Answer = { ok: false, time: 3, status: 502, problem: 'HTTP 502' };
const closed: Answer = { ok: false, time: 1, problem: 'Connection refused' };

beforeEach(() => vi.useFakeTimers({ now: START }));
afterEach(() => vi.useRealTimers());

const setup = (path?: string) => {
  const core = fakeCore(path);
  const answers = new Map<string, Answer>([['tcp://1.1.1.1:443', { ok: true, time: 9 }]]);
  const asked: string[] = [];
  const probe = async (target: Target) => {
    asked.push(textOf(target));
    return answers.get(textOf(target)) ?? closed;
  };
  const checks = createChecks(core, { probe, certificate: async () => null });
  checks.module.start!(core);
  const pass = (time: number) => vi.advanceTimersByTimeAsync(time);
  const check = (id = 'app-jellyfin') => core.items.one('check', id) as unknown as Item & Record<string, unknown>;
  const events = () =>
    core.items.all('event') as unknown as (Item & { at: number; endedAt?: number; reason?: string })[];
  return { core, checks, answers, asked, pass, check, events };
};
const jellyfin = { id: 'jellyfin', name: 'Jellyfin', state: 'running', addresses: ['10.0.0.5:8096'] };

describe('checks', () => {
  it('checks an app about every minute without settings', async () => {
    const { core, answers, asked, pass, check } = setup();
    answers.set('http://10.0.0.5:8096', up);
    core.put('app', [jellyfin]);
    await pass(40 * SECOND);
    expect(check()).toMatchObject({
      name: 'Jellyfin',
      app: 'jellyfin',
      state: 'running',
      up: 100,
      responseTime: 12.3,
      type: 'http',
      target: 'http://10.0.0.5:8096',
    });
    await pass(20 * MINUTE);
    const count = asked.filter((text) => text === 'http://10.0.0.5:8096').length;
    expect(count).toBeGreaterThan(17);
    expect(count).toBeLessThan(25);
  });

  it('never reports an app that it could not reach once', async () => {
    const { core, pass, check, events } = setup();
    core.put('app', [jellyfin]);
    await pass(3 * HOUR);
    expect(check()).toBeUndefined();
    expect(events()).toEqual([]);
  });

  it('looks twice more before an app is down, and keeps the outage', async () => {
    const { core, answers, asked, pass, check, events } = setup();
    answers.set('http://10.0.0.5:8096', up);
    core.put('app', [jellyfin]);
    await pass(MINUTE);
    answers.set('http://10.0.0.5:8096', broken);
    for (const before = asked.length; !asked.slice(before).includes('http://10.0.0.5:8096'); ) await pass(SECOND);
    answers.set('http://10.0.0.5:8096', up);
    await pass(2 * MINUTE);
    expect(events()).toEqual([]);
    answers.set('http://10.0.0.5:8096', broken);
    await pass(3 * MINUTE);
    expect(check()).toMatchObject({ state: 'down', up: 0, problem: 'HTTP 502' });
    answers.set('http://10.0.0.5:8096', up);
    await pass(MINUTE);
    expect(check()).toMatchObject({ state: 'running', up: 100 });
    expect(check().problem).toBeUndefined();
    expect(events()).toMatchObject([{ name: 'Jellyfin outage', reason: 'HTTP 502', app: 'jellyfin' }]);
    expect(events()[0]!.endedAt! - events()[0]!.at).toBeGreaterThan(2 * MINUTE);
  });

  it('follows a new address and finds HTTPS behind a wrong answer', async () => {
    const { core, answers, pass, check, events } = setup();
    answers.set('http://10.0.0.5:8096', { ok: true, time: 1, status: 400 });
    answers.set('https://10.0.0.5:8096', up);
    core.put('app', [jellyfin]);
    await pass(MINUTE);
    expect(check().target).toBe('https://10.0.0.5:8096');
    answers.clear();
    answers.set('http://10.0.0.9:8096', up);
    answers.set('tcp://1.1.1.1:443', { ok: true, time: 9 });
    core.put('app', [{ ...jellyfin, addresses: ['10.0.0.9:8096'] }]);
    await pass(2 * MINUTE);
    expect(check()).toMatchObject({ target: 'http://10.0.0.9:8096', state: 'running' });
    expect(events()).toEqual([]);
  });

  it('pauses with the app and leaves out apps that another service checks', async () => {
    const { core, answers, pass, check } = setup();
    answers.set('http://10.0.0.5:8096', up);
    core.put('app', [jellyfin]);
    await pass(MINUTE);
    answers.set('http://10.0.0.5:8096', closed);
    core.put('app', [{ ...jellyfin, state: 'stopped' }]);
    await pass(10 * MINUTE);
    expect(check().state).toBe('stopped');
    core.put('check', [
      {
        id: 'kuma-1',
        name: 'Jellyfin',
        app: 'jellyfin',
        state: 'running',
        up: 100,
        from: [{ plugin: 'uptime-kuma', connection: 'k', id: '1' }],
      },
    ]);
    await pass(5 * SECOND);
    expect(core.applied.findLast(({ collector }) => collector === 'app-jellyfin')!.items).toEqual({ check: [] });
  });

  it('does not blame public addresses when the internet is gone', async () => {
    const { core, answers, pass, check, events } = setup();
    answers.set('http://10.0.0.5:8096', up);
    answers.set('https://203.0.113.9', up);
    core.put('app', [jellyfin, { id: 'blog', name: 'Blog', state: 'running', link: 'https://203.0.113.9' }]);
    await pass(MINUTE);
    answers.delete('tcp://1.1.1.1:443');
    answers.delete('https://203.0.113.9');
    await pass(5 * MINUTE);
    expect(core.items.one('internet', 'internet')).toMatchObject({ state: 'offline' });
    expect(check('app-blog').state).toBe('running');
    expect(events().map(({ name }) => name)).toEqual(['Internet outage']);
    answers.set('tcp://8.8.8.8:443', { ok: true, time: 21 });
    await pass(MINUTE);
    expect(core.items.one('internet', 'internet')).toMatchObject({ state: 'online', latency: 21 });
    expect(events()[0]!.endedAt).toBeGreaterThan(START);
  });

  it('does not call an app down when the name of its container is not known here', async () => {
    const { core, answers, pass, check, events } = setup();
    answers.set('http://web.media', up);
    const web = { id: 'web', name: 'Web', state: 'running', addresses: ['web.media:80'] };
    core.put('app', [web]);
    await pass(MINUTE);
    expect(check('app-web')).toMatchObject({ state: 'running', target: 'http://web.media' });
    const unknown: Answer = { ok: false, time: 1, problem: 'Name not found' };
    answers.set('http://web.media', unknown);
    await pass(10 * MINUTE);
    const last = core.applied.filter(({ collector }) => collector === 'app-web').at(-1)!;
    expect(last.items.check).toEqual([]);
    expect(events()).toEqual([]);
    answers.set('https://203.0.113.9', up);
    core.put('app', [{ ...web, link: 'https://203.0.113.9' }]);
    await pass(40 * MINUTE);
    expect(check('app-web')).toMatchObject({ state: 'running', target: 'https://203.0.113.9' });
    answers.set('https://203.0.113.9', unknown);
    await pass(5 * MINUTE);
    expect(check('app-web')).toMatchObject({ state: 'down', problem: 'Name not found' });
  });

  it('keeps own checks, outages and targets over a restart', async () => {
    const { mkdtempSync, rmSync } = await import('node:fs');
    const folder = mkdtempSync('/tmp/labstead-checks-');
    const first = setup(`${folder}/a.db`);
    first.answers.set('tcp://10.0.0.7:5432', { ok: true, time: 1 });
    first.answers.set('http://10.0.0.5:8096', up);
    first.core.put('app', [jellyfin]);
    const own = first.checks.save({ name: 'Database', target: '10.0.0.7:5432', every: 20 * SECOND });
    await first.pass(MINUTE);
    expect(first.check(own.id)).toMatchObject({ name: 'Database', state: 'running', type: 'tcp' });
    first.answers.delete('http://10.0.0.5:8096');
    await first.pass(3 * MINUTE);
    const { since } = first.check();
    first.checks.module.stop!(first.core);
    first.core.db.close();
    const second = setup(`${folder}/a.db`);
    second.answers.set('tcp://10.0.0.7:5432', { ok: true, time: 1 });
    second.core.put('app', [jellyfin]);
    await second.pass(MINUTE);
    expect(second.check()).toMatchObject({ state: 'down', since });
    expect(second.events()).toHaveLength(1);
    second.checks.pause(own.id, true);
    await second.pass(5 * SECOND);
    second.checks.remove(own.id);
    expect(second.checks.list()).toEqual([]);
    expect(() => second.checks.remove('app-jellyfin')).toThrow('only paused');
    rmSync(folder, { recursive: true });
  });

  it('shows an own check that never answered as down and finds the right way later', async () => {
    const { checks, answers, pass, check } = setup();
    const { id } = checks.save({ name: 'Cache', target: '10.0.0.7:8000' });
    await pass(2 * MINUTE);
    expect(check(id)).toMatchObject({ state: 'down', problem: 'Connection refused' });
    answers.set('tcp://10.0.0.7:8000', { ok: true, time: 1 });
    const run = checks.run(id);
    await pass(SECOND);
    await run;
    expect(check(id)).toMatchObject({ state: 'running', type: 'tcp' });
    checks.pause(id, true);
    expect(check(id)).toMatchObject({ state: 'stopped' });
  });
});
