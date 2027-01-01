import { randomUUID } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import type { ChatChunk, Draft, MadeWidget, Report, Talk, TalkPart, TalkTurn, Task } from '@labstead/protocol';
import { type ChatView, foldChat } from '@labstead/protocol';

type Entry = { id: string } & Record<string, unknown>;
export interface Stage {
  list(topic: string): Map<string, Entry>;
  put(topic: string, entries: Entry[], gone?: string[]): void;
  run(action: string, kind: string, id: string): unknown;
}
interface Line {
  wait?: number;
  step?: [icon: string, busy: string, done: string];
  part?: Exclude<TalkPart, { type: 'text' }>;
  text?: string;
}
const sendPart = (send: (chunk: ChatChunk) => void, id: string, part: TalkPart) => {
  if (part.type !== 'text') return send({ type: 'data-part', id, data: part });
  send({ type: 'text-start', id });
  send({ type: 'text-delta', id, delta: part.text });
};
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const MODEL = { name: 'Claude Opus 5.6', logo: 'claude-ai' };
const models = [
  ['claude-opus-5-6', 'Claude Opus 5.6', 'chat'],
  ['claude-sonnet-5-6', 'Claude Sonnet 5.6', 'chat'],
  ['claude-haiku-5-5', 'Claude Haiku 5.5', 'fast'],
].map(([id, name, role]) => ({
  id: `claude/${id}`,
  name,
  provider: 'Claude',
  logo: 'claude-ai',
  connection: 'claude',
  for: role,
  local: false,
}));

export function createAssistant(stage: Stage, slow = 1) {
  const talks = new Map<string, Talk>();
  const live = new Map<string, { view: ChatView; tell: Set<(chunk: ChatChunk) => void>; stopped: boolean }>();
  const waits = new Map<string, () => void>();
  const head = ({ turns: _, ...rest }: Talk) => rest as unknown as Entry;
  const firstOf = (kind: string) => [...stage.list(`items:${kind}`).values()];
  const down = () => firstOf('app').find((app) => app.id === 'immich' || app.state === 'down') ?? firstOf('app')[0]!;

  const approval = (what: string, on: Entry | undefined, end: () => void): TalkPart & { type: 'approval' } => {
    const id = `ask-${randomUUID().slice(0, 8)}`;
    const task: Task = {
      id,
      what,
      kind: 'action',
      ...(on ? { on: { kind: String(on.kind), id: on.id, name: String(on.name) } } : {}),
      by: { id: 'chat', name: 'Chat', kind: 'assistant' },
      state: 'approval',
      steps: [],
      done: null,
      started: Date.now(),
      ended: null,
    };
    stage.put('tasks', [task as unknown as Entry]);
    waits.set(id, end);
    return { type: 'approval', task: id };
  };
  const script = (question: string, mode: string): Line[] => {
    const q = question.toLowerCase();
    const app = firstOf('app').find((one) => q.includes(String(one.name).toLowerCase())) ?? down();
    const on = { kind: 'app', id: app.id, name: String(app.name) };
    if (/restart/.test(q)) {
      const read: Line = { step: ['package', `Reading ${app.name}…`, `Read ${app.name}`] };
      if (mode === 'read')
        return [
          read,
          { part: { type: 'blocked', action: 'restart', label: `Restart ${app.name}`, on, permission: 'restart' } },
          { text: `${app.name} can be restarted.\n\nThe permission mode does not allow it from the chat.` },
        ];
      return [
        read,
        { part: approval('Restart', app, () => stage.run('restart', 'app', app.id)) },
        { text: `${app.name} can be restarted safely.\n\nNo other app depends on it. It takes about 20 seconds.` },
      ];
    }
    if (/fail|broken answer/.test(q)) return [{ wait: 300 }, { text: '!' }];
    if (/memory|limit|fix/.test(q)) {
      const before = `services:\n  ${app.id}:\n    image: ${app.id}:2.1\n    mem_limit: 2g\n    restart: always\n`;
      return [
        { step: ['terminal', 'Reading logs…', 'Read 16 log lines'] },
        { step: ['fileedit', 'Preparing the change…', 'Prepared the change'] },
        { part: { type: 'diff', path: `stacks/${app.id}/compose.yaml`, before, after: before.replace('2g', '3g') } },
        { part: approval(`Raise the memory limit of ${app.name}`, app, () => {}) },
        {
          text: `${app.name} runs out of memory.\n\nIt used 2.2 GiB with a limit of 2 GiB and was stopped 14 times today. A limit of 3 GiB is enough.`,
        },
      ];
    }
    if (/everything/.test(q))
      return [
        ...['machines', 'apps', 'volumes', 'jobs', 'updates', 'certificates'].map(
          (kind): Line => ({ wait: 1200, step: ['search', `Reading ${kind}…`, `Read ${kind}`] }),
        ),
        { text: 'Everything works.\n\nNothing needs attention today.' },
      ];
    if (/power|temperature|memory|hot/.test(q))
      return [
        { step: ['server', 'Reading machines…', 'Read 2 machines'] },
        { part: { type: 'widget', kind: 'memory', size: '1x1' } },
        { part: { type: 'widget', kind: 'cpu', size: '1x1' } },
        { text: 'All machines are within their normal range.\n\nThe busiest one uses 23% of its CPU.' },
      ];
    return [
      { step: ['package', `Reading ${app.name}…`, `Read ${app.name}`] },
      { step: ['terminal', 'Reading logs…', 'Read 30 log lines'] },
      { part: { type: 'widget', kind: 'app', size: '2x1', source: app.id } },
      {
        text: `${app.name} is ${app.state}.\n\n${app.problem ?? 'Memory use is stable and there are no errors in the last 24 hours'}. The last change was 2 days ago.`,
      },
    ];
  };

  const play = async (talk: Talk, turn: TalkTurn, lines: Line[], first: TalkPart[] = []) => {
    const own = { view: null as unknown as ChatView, tell: new Set<(chunk: ChatChunk) => void>(), stopped: false };
    live.set(talk.id, own);
    const send = (chunk: ChatChunk) => {
      own.view = foldChat(own.view ?? null, chunk)!;
      Object.assign(turn, own.view.turn, { id: turn.id, time: turn.time });
      for (const tell of own.tell) tell(chunk);
    };
    send({
      type: 'start',
      messageId: turn.id,
      messageMetadata: { talk: talk.id, title: talk.title, time: turn.time, model: MODEL },
    });
    for (const [i, part] of first.entries()) sendPart(send, `old-${i}`, part);
    Object.assign(talk, { state: 'streaming' });
    stage.put('talks', [head(talk)]);
    let count = 0;
    let state: TalkTurn['state'] = 'done';
    for (const line of lines) {
      if (own.stopped) break;
      const id = `new-${++count}`;
      await pause((line.wait ?? 40) * slow);
      if (line.step) {
        const [icon, busy, done] = line.step;
        send({ type: 'data-part', id, data: { type: 'step', icon, text: busy, state: 'busy' } });
        await pause(650 * slow);
        send({
          type: 'data-part',
          id,
          data: { type: 'step', icon, text: done, state: own.stopped ? 'failed' : 'done' },
        });
      }
      if (line.part) send({ type: 'data-part', id, data: line.part });
      if (line.text === '!') {
        state = 'failed';
        send({ type: 'error', errorText: 'Claude could not be reached.' });
      } else if (line.text) {
        send({ type: 'text-start', id });
        for (const word of line.text.split(/(?<= )/)) {
          if (own.stopped) break;
          send({ type: 'text-delta', id, delta: word });
          await pause(28 * slow);
        }
        send({ type: 'text-end', id });
      }
    }
    if (own.stopped) state = 'stopped';
    else if (turn.parts.some((part) => part.type === 'approval' && waits.has(part.task))) state = 'approval';
    send({ type: 'finish', messageMetadata: { state } });
    Object.assign(talk, { state: state === 'approval' ? 'approval' : 'done' });
    live.delete(talk.id);
    stage.put('talks', [head(talk)]);
  };
  const stream = (id: string, answer: ServerResponse) => {
    const own = live.get(id);
    if (!own) return void answer.writeHead(204).end();
    answer.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
    const write = (chunk: ChatChunk) => {
      answer.write(`data: ${JSON.stringify(chunk)}\n\n`);
      if (chunk.type === 'finish') answer.end('data: [DONE]\n\n');
    };
    const { turn, ids, ...mark } = own.view;
    write({ type: 'start', messageId: turn.id, messageMetadata: mark });
    for (const [i, part] of turn.parts.entries()) sendPart(write, ids[i]!, part);
    own.tell.add(write);
    answer.on('close', () => own.tell.delete(write));
  };

  const calls: Record<string, (input: any) => unknown> = {
    'assistant.models': () => models,
    'assistant.talk': ({ id }) => talks.get(id),
    'assistant.stop'({ id }) {
      const own = live.get(id);
      if (own) own.stopped = true;
    },
    'assistant.forget'({ id }) {
      talks.delete(id);
      stage.put('talks', [], [id]);
    },
    'tasks.approve': ({ id, yes }) => {
      const task = stage.list('tasks').get(id) as unknown as Task;
      const end = waits.get(id);
      waits.delete(id);
      const next: Task = { ...task, state: yes ? 'done' : 'declined', ended: Date.now() };
      if (yes) end?.();
      stage.put('tasks', [next as unknown as Entry]);
      for (const report of stage.list('reports').values())
        if (report.task === id) stage.put('reports', [{ ...report, state: 'done' }]);
      for (const talk of talks.values()) {
        const turn = talk.turns.find((one) => one.parts.some((part) => part.type === 'approval' && part.task === id));
        if (turn)
          void play(
            talk,
            turn,
            [{ wait: 500, text: yes ? 'Done, it responds again.' : 'Nothing was changed.' }],
            turn.parts,
          );
      }
      return next;
    },
    'assistant.draft': async ({ ask, before, widgets = [] }): Promise<Draft> => {
      await pause(1200 * slow);
      const q = String(ask).toLowerCase();
      const steps = [{ icon: 'search', text: 'Searched the ready widgets' }];
      if (/color|pink|picture/.test(q))
        return {
          recipe: null,
          steps,
          text: 'Colors and pictures can not be changed. All widgets use the same look.',
          faults: [],
        };
      if (/stream|watch/.test(q))
        return {
          recipe: null,
          steps,
          text: 'This data comes from Jellyfin, which is not connected.',
          plugin: { id: 'jellyfin', name: 'Jellyfin' },
          faults: [],
        };
      const ready = (widgets as { kind: string; name: string }[]).find((one) => q === one.name.toLowerCase());
      if (ready && !before)
        return { recipe: null, steps, text: `The widget ${ready.name} already shows this.`, ready, faults: [] };
      const list = /list|all/.test(q);
      const recipe = {
        ...(before ?? { title: 'Top memory', reads: 'app.memory' }),
        shows: list ? ['list'] : /graph/.test(q) ? ['number', 'line', 'graph'] : ['number', 'line', 'bars'],
        size: list ? 'medium' : 'small',
      } as Draft['recipe'];
      const made = before ? { icon: 'pencil', text: 'Updated the widget' } : { icon: 'box', text: 'Made the widget' };
      return {
        recipe,
        steps: [...steps, { icon: 'eye', text: 'Read memory of apps' }, made],
        text: 'Immich uses the most memory. All apps together use 9.4 GiB.',
        faults: [],
      };
    },
    'assistant.keep': ({ id = `made-${randomUUID().slice(0, 8)}`, recipe, talk }): MadeWidget => {
      const made = { id, recipe, by: 'Claude', time: Date.now(), talk };
      stage.put('made', [made as unknown as Entry]);
      return made;
    },
    'assistant.drop': ({ id }) => stage.put('made', [], [id]),
  };
  const reports = () => {
    const app = down();
    const before = `services:\n  ${app.id}:\n    image: ${app.id}:2.1\n    mem_limit: 2g\n`;
    const waiting = approval(`Raise the memory limit of ${app.name}`, app, () => {});
    const list: Report[] = [
      {
        id: 'report-1',
        title: `${app.name} runs out of memory`,
        text: `${app.name} runs out of memory.\n\nIt used 2.2 GiB with a limit of 2 GiB and was stopped 14 times since 14:27. Raising the limit to 3 GiB solves it. Mini PC has 18 GiB free.`,
        state: 'approval',
        time: Date.now() - 12 * 60_000,
        issue: 'x',
        task: waiting.task,
        parts: [
          { type: 'step', icon: 'terminal', text: 'Read 16 log lines', state: 'done' },
          { type: 'step', icon: 'commit', text: 'Read 4 changes', state: 'done' },
          { type: 'diff', path: `stacks/${app.id}/compose.yaml`, before, after: before.replace('2g', '3g') },
          waiting,
        ],
      },
      {
        id: 'report-2',
        title: 'NAS is offline',
        text: '',
        state: 'busy',
        time: Date.now() - 40_000,
        issue: 'y',
        parts: [],
      },
      {
        id: 'report-3',
        title: 'The certificate expired',
        text: 'The certificate expired.\n\nIt is renewed by hand. A new one was installed yesterday.',
        state: 'done',
        time: Date.now() - 26 * 3_600_000,
        issue: 'z',
        parts: [],
      },
    ];
    stage.put('reports', list as unknown as Entry[]);
  };
  return {
    calls,
    reports,
    async answer(path: string, answer: ServerResponse, body: () => Promise<any>, mode: () => string) {
      const follow = /^\/api\/chat\/([^/]+)\/stream$/.exec(path);
      if (follow) return stream(decodeURIComponent(follow[1]!), answer);
      const input = await body();
      const time = Date.now();
      const talk: Talk = talks.get(input.talk) ?? {
        id: randomUUID(),
        title: input.text,
        time,
        by: 'alex',
        state: 'streaming',
        turns: [],
      };
      talks.set(talk.id, talk);
      talk.turns.push({
        id: randomUUID(),
        from: 'user',
        parts: [{ type: 'text', text: input.text }],
        time,
        state: 'done',
      });
      const turn: TalkTurn = { id: randomUUID(), from: 'assistant', parts: [], time, state: 'streaming', model: MODEL };
      talk.turns.push(turn);
      void play(talk, turn, script(input.text, input.mode ?? mode()));
      stream(talk.id, answer);
    },
  };
}
