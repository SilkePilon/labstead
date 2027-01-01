import { type ChatView, chatReader, type Report, type Talk, type Usage } from '@labstead/protocol';
import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { createAssistant } from '../../src/assistant/index.ts';
import { createHome, type Home } from './home.ts';
import { type Move, scripted } from './script.ts';

const setup = async (moves: Parameters<typeof scripted>[0], options = {}) => {
  const home = createHome(options);
  const script = scripted(moves);
  const part = createAssistant(home, script.open);
  await part.start!(home);
  const alex = home.user('alex', 'admin');
  const post = (body: unknown, user = 'alex') =>
    home.api.routes.request('/api/chat', { method: 'POST', body: JSON.stringify(body), headers: { 'x-test': user } });
  const talkOf = (id: string, who = alex) =>
    home.handlers['assistant.talk']!({ id }, who, new AbortController().signal) as Talk;
  return { home, script, part, alex, post, talkOf };
};
const readAll = async (answer: Response): Promise<{ view: ChatView; text: string }> => {
  const text = await answer.text();
  const view = chatReader()(text);
  if (!view) throw new Error(text);
  return { view, text };
};
const until = async (test: () => boolean) => {
  for (let i = 0; i < 200; i++) {
    if (test()) return;
    await new Promise((done) => setTimeout(done, 5));
  }
  throw new Error('This did not happen in time');
};
const tool = (name: string, input: unknown): Move => ({ calls: [{ name, input }] });
const offers = [{ kind: 'app', name: 'App', what: 'One app', sizes: ['1x1', '2x1'], source: 'app' }];

describe('answering', () => {
  it('reads, shows steps and a widget, and stores the answer', async () => {
    const { home, post, talkOf, script } = await setup([
      { text: 'Let me look.', ...tool('read_item', { kind: 'app', id: 'immich' }) },
      tool('show_widget', { widget: 'app', id: 'immich' }),
      { text: ['Immich is down.', '\n\nIt ran out ', 'of memory.'] },
    ]);
    const answer = await post({ text: 'Why is Immich down?', widgets: offers });
    expect(answer.headers.get('x-vercel-ai-ui-message-stream')).toBe('v1');
    const { view } = await readAll(answer);
    expect(view.turn.state).toBe('done');
    expect(view.turn.parts).toEqual([
      { type: 'step', icon: 'package', text: 'Read Immich', state: 'done' },
      { type: 'step', icon: 'apps', text: 'Added the widget App', state: 'done' },
      { type: 'widget', kind: 'app', size: '2x1', source: 'immich' },
      { type: 'text', text: 'Immich is down.\n\nIt ran out of memory.' },
    ]);
    const talk = talkOf(view.talk);
    expect(talk).toMatchObject({ title: 'Why is Immich down?', by: 'alex', state: 'done' });
    expect(talk.turns.map((turn) => turn.from)).toEqual(['user', 'assistant']);
    expect(talk.turns[1]!.parts).toEqual(view.turn.parts);
    expect(talk.turns[1]!.model).toEqual({ name: 'Claude Opus 5.6' });
    expect(home.handlers['assistant.talks']!({}, home.user('sam', 'admin'), new AbortController().signal)).toEqual([]);
    const seen = JSON.stringify(script.prompts[1]!.prompt);
    expect(seen).toContain('Out of memory');
    expect(seen).toMatch(/<data [0-9a-f]{8}>/);
  });
  it('remembers the chat and keeps the beginning the same', async () => {
    const { post, script } = await setup([tool('list_issues', {}), { text: 'All fine.' }, { text: 'Yes, still.' }]);
    const first = await readAll(await post({ text: 'Everything ok?' }));
    await readAll(await post({ talk: first.view.talk, text: 'Sure?' }));
    const [one, , three] = script.prompts;
    expect(three!.prompt[0]).toEqual(one!.prompt[0]);
    expect(three!.tools).toEqual(one!.tools);
    expect(three!.prompt[1]).toEqual(one!.prompt[1]);
    expect(three!.prompt.map((message) => message.role)).toEqual([
      'system',
      'user',
      'assistant',
      'tool',
      'assistant',
      'user',
    ]);
  });
  it('keeps chats private', async () => {
    const { home, post } = await setup([{ text: 'Hi.' }]);
    const { view } = await readAll(await post({ text: 'Hello' }));
    home.user('sam', 'admin');
    expect((await post({ talk: view.talk, text: 'More' }, 'sam')).status).toBe(404);
    expect(
      (await home.api.routes.request(`/api/chat/${view.talk}/stream`, { headers: { 'x-test': 'sam' } })).status,
    ).toBe(404);
    expect((await post({ text: 'Hello' }, 'nobody')).status).toBe(401);
    expect((await post({ text: '' })).status).toBe(422);
  });
  it('finishes after the page is closed and can be followed again', async () => {
    const gate = Promise.withResolvers<void>();
    const { home, post, talkOf } = await setup([{ text: ['One', ' two', ' three'], wait: gate.promise }]);
    const answer = await post({ text: 'Count' });
    const reader = answer.body!.getReader();
    const view = chatReader()(new TextDecoder().decode((await reader.read()).value))!;
    await reader.cancel();
    expect(talkOf(view.talk).state).toBe('streaming');
    const again = await home.api.routes.request(`/api/chat/${view.talk}/stream`, { headers: { 'x-test': 'alex' } });
    expect((await post({ talk: view.talk, text: 'More' })).status).toBe(409);
    gate.resolve();
    expect((await readAll(again)).view.turn.parts).toEqual([{ type: 'text', text: 'One two three' }]);
    expect(talkOf(view.talk).turns[1]).toMatchObject({ state: 'done', parts: [{ text: 'One two three' }] });
    expect(
      (await home.api.routes.request(`/api/chat/${view.talk}/stream`, { headers: { 'x-test': 'alex' } })).status,
    ).toBe(204);
  });
  it('can be stopped', async () => {
    const { home, post, talkOf, alex } = await setup([{ text: ['Half', ' done'], wait: new Promise(() => {}) }]);
    const answer = await post({ text: 'Count' });
    const id = (home.handlers['assistant.talks']!({}, alex, new AbortController().signal) as { id: string }[])[0]!.id;
    await until(() => home.sent.some((one) => one.topic === 'talks'));
    await new Promise((done) => setTimeout(done, 20));
    await home.handlers['assistant.stop']!({ id }, alex, new AbortController().signal);
    expect((await readAll(answer)).view.turn.state).toBe('stopped');
    expect(talkOf(id).turns[1]!.state).toBe('stopped');
  });
  it('explains faults in plain words', async () => {
    const error = (status: number, message = 'x') => Object.assign(new Error(message), { statusCode: status });
    for (const [fail, text] of [
      [error(401), 'Claude refused the key'],
      [error(404), 'does not know the model'],
      [error(400, 'model does not support tools'), 'can not use tools'],
      [new TypeError('fetch failed'), 'could not be reached'],
    ] as const) {
      const { post } = await setup([{ fail }]);
      const { view } = await readAll(await post({ text: 'Hi' }));
      expect(view.turn).toMatchObject({ state: 'failed', fault: expect.stringContaining(text) });
    }
    const { post } = await setup([{ reason: 'content-filter' }]);
    expect((await readAll(await post({ text: 'Hi' }))).view.turn.fault).toContain('declined');
  });
  it('ends a loop that never stops reading', async () => {
    const { post, script } = await setup([{ ...tool('list_issues', {}), text: 'Still looking.' }]);
    const { view } = await readAll(await post({ text: 'Loop' }));
    expect(script.used()).toBe(16);
    expect(view.turn.parts.at(-1)).toEqual({ type: 'text', text: 'Still looking.' });
  });
});

describe('approval', () => {
  const ask = [
    tool('run_action', { action: 'restart', kind: 'app', id: 'jellyfin' }),
    { text: 'Jellyfin can be restarted.' },
  ];
  it('continues the same answer after a yes', async () => {
    const { home, post, talkOf, script } = await setup([
      ...ask,
      (prompt) => ({ text: prompt.includes('Done: Restart Jellyfin') ? 'It runs again.' : 'No result.' }),
    ]);
    const { view } = await readAll(await post({ text: 'Restart Jellyfin' }));
    expect(view.turn.state).toBe('approval');
    const part = view.turn.parts.find((one) => one.type === 'approval')!;
    expect(home.acted).toEqual([]);
    await home.decide((part as { task: string }).task, true);
    await until(() => talkOf(view.talk).state === 'done');
    const turn = talkOf(view.talk).turns[1]!;
    expect(turn.id).toBe(view.turn.id);
    expect(turn.parts.filter((one) => one.type === 'text').map((one) => one.text)).toEqual([
      'Jellyfin can be restarted.',
      'It runs again.',
    ]);
    expect(home.acted).toHaveLength(1);
    expect(script.used()).toBe(3);
  });
  it('continues after a no, and after a restart of the site', async () => {
    const { home, post, talkOf, part } = await setup([...ask, { text: 'Nothing was changed.' }]);
    const { view } = await readAll(await post({ text: 'Restart Jellyfin' }));
    await part.stop!(home);
    const script = scripted([{ text: 'Nothing was changed.' }]);
    const task = (view.turn.parts.find((one) => one.type === 'approval') as { task: string }).task;
    await home.decide(task, false);
    expect(talkOf(view.talk).state).toBe('approval');
    const again = createAssistantAgain(home, script.open);
    await again.start!(home);
    await until(() => talkOf(view.talk).state === 'done');
    expect(JSON.stringify(script.prompts[0]!.prompt)).toContain('Declined: Restart Jellyfin');
    expect(home.acted).toEqual([]);
  });
});
const createAssistantAgain = (home: Home, open: Parameters<typeof createAssistant>[1]) => {
  const { migrate } = home.db;
  home.db.migrate = () => {};
  home.api.routes = new Hono();
  const made = createAssistant(home, open);
  home.db.migrate = migrate;
  return made;
};

describe('limits', () => {
  it('counts tokens and stops at the monthly limit', async () => {
    const { home, post, alex } = await setup([
      { ...tool('list_issues', {}), tokens: { input: 100_000, cached: 50_000, output: 1000 } },
      { text: 'Fine.', tokens: { input: 1000, output: 100 } },
    ]);
    await readAll(await post({ text: 'Ok?' }));
    const usage = (await home.handlers['assistant.usage']!({}, alex, new AbortController().signal)) as Usage;
    expect(usage).toMatchObject({ answers: 1, input: 101_000, cached: 50_000, output: 1100, exact: true });
    expect(usage.cost).toBeCloseTo((101_000 * 4 + 50_000 * 0.2 + 1100 * 20) / 1e6, 6);
    home.put_({ budget: 0.4 });
    const refused = await post({ text: 'More?' });
    expect(refused.status).toBe(429);
    expect(await refused.json()).toMatchObject({ code: 'budget' });
  });
  it('stops in the middle when the limit is reached', async () => {
    const { home, post, script } = await setup([{ ...tool('list_issues', {}), tokens: { input: 200_000 } }]);
    home.put_({ budget: 0.5 });
    const { view } = await readAll(await post({ text: 'Ok?' }));
    expect(script.used()).toBe(1);
    expect(view.turn.fault).toContain('monthly limit');
  });
  it('does nothing at all when it is off', async () => {
    const home = createHome();
    home.put_({ on: false, investigate: true });
    const part = createAssistant(home, scripted([{ text: 'x' }]).open);
    await part.start!(home);
    const alex = home.user('alex', 'admin');
    const call = (name: string, input: unknown) => async () =>
      home.handlers[name as 'assistant.talks']!(input as never, alex, new AbortController().signal);
    expect(
      (
        await home.api.routes.request('/api/chat', {
          method: 'POST',
          body: '{"text":"hi"}',
          headers: { 'x-test': 'alex' },
        })
      ).status,
    ).toBe(404);
    await expect(call('assistant.models', {})()).rejects.toMatchObject({ status: 404 });
    await expect(call('assistant.draft', { ask: 'x' })()).rejects.toMatchObject({ status: 404 });
    home.issue({ id: 'i1', title: 'Immich is down' });
    expect(part.loaded()).toBe(false);
  });
});

describe('investigation', () => {
  const look = (home: Home, issue: string, who: ReturnType<Home['user']>) =>
    home.handlers['assistant.look']!({ issue }, who, new AbortController().signal) as Promise<Report>;
  const last = (home: Home) =>
    home.sent.filter((one) => one.topic === 'reports').at(-1)?.entries[0] as Report | undefined;
  it('writes a report with a change that waits, once per issue', async () => {
    const { home, alex, script } = await setup([
      tool('read_logs', { kind: 'app', id: 'immich', level: 'error' }),
      tool('change_app', {
        app: 'immich',
        title: 'Raise the memory limit of Immich',
        why: 'It runs out of memory',
        memory: '3 GiB',
      }),
      { text: 'Immich runs out of memory.\n\nThe limit is 2 GiB. A limit of 3 GiB solves it.' },
    ]);
    home.put_({ investigate: true, mode: 'full' });
    home.issue({ id: 'i1', title: 'Immich is down', kind: 'app', on: 'immich', app: 'immich' });
    const report = await look(home, 'i1', alex);
    expect(report).toMatchObject({ title: 'Immich is down', state: 'busy', issue: 'i1' });
    await until(() => last(home)?.state === 'approval');
    expect(last(home)).toMatchObject({
      title: 'Immich runs out of memory',
      task: 'task-1',
      text: expect.stringContaining('3 GiB'),
    });
    expect(last(home)!.parts!.map((part) => part.type)).toEqual(['step', 'step', 'diff', 'approval']);
    expect(home.changed).toEqual([]);
    expect((await look(home, 'i1', alex)).id).toBe(report.id);
    expect(script.used()).toBe(3);
    await home.decide('task-1', true);
    await until(() => last(home)?.state === 'done');
    expect(home.changed).toHaveLength(1);
  });
  it('tells when it could not finish', async () => {
    const { home, alex } = await setup([{ fail: Object.assign(new Error('x'), { statusCode: 401 }) }]);
    home.issue({ id: 'i2', title: 'Pi-hole is down', kind: 'app', on: 'pihole', app: 'pihole' });
    await look(home, 'i2', alex);
    await until(() => last(home)?.state === 'failed');
    expect(last(home)!.text).toContain('refused the key');
  });
});
