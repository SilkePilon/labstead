import {
  type ChatInput,
  chatReader,
  type Settings,
  type TalkPart,
  type TalkTurn,
  type Trouble,
  type WidgetOffer,
} from '@labstead/protocol';
import { at } from '../live/base';
import { CallFault, faultOf, run, signedOut } from '../live/call';
import { inside } from '../live/session';
import { docOf, entryOf } from '../live/topics';
import { signal } from '../state/signal';
import { isOffered } from '../widgets/offer';
import { pluginWidgets, widgets } from '../widgets/registry';

export type Mode = Settings['assistant']['mode'];
export interface Shown {
  id: string;
  title: string;
  turns: TalkTurn[];
}
interface State {
  open: Shown | null;
  starting: boolean;
  model: string | null;
  mode: Mode | null;
}
const NEW = 'new';
const KEPT = 'assistant';
const remembered = (): Partial<Pick<State, 'model' | 'mode'>> & { talk?: string } => {
  try {
    return {
      ...JSON.parse(localStorage.getItem(KEPT) ?? '{}'),
      talk: sessionStorage.getItem(KEPT) ?? undefined,
    };
  } catch {
    return {};
  }
};
const { model = null, mode = null, talk: last } = remembered();
export const talks = signal<State>({ open: null, starting: false, model, mode });
const store = (run: () => void) => {
  try {
    run();
  } catch {
    return;
  }
};
const order: Mode[] = ['read', 'ask', 'full'];
export const strictest = (own: Mode | null, all: Mode) => (own && order.indexOf(own) < order.indexOf(all) ? own : all);
export function choose(next: Partial<Pick<State, 'model' | 'mode'>>) {
  talks.set(next);
  const { model, mode } = talks.get();
  store(() => localStorage.setItem(KEPT, JSON.stringify({ model, mode })));
}

export const isBusy = (shown: Shown | null) => shown?.turns.at(-1)?.state === 'streaming';
const keepOpen = (id: string | null) =>
  store(() => (id ? sessionStorage.setItem(KEPT, id) : sessionStorage.removeItem(KEPT)));

const LONGEST = 200;
export const offers = (): WidgetOffer[] =>
  [...widgets, ...pluginWidgets()]
    .filter((widget) => widget.id !== 'assistant' && isOffered(widget.id))
    .slice(0, LONGEST)
    .map(({ id, name, what, sizes, pick }) => ({
      kind: id.slice(0, 80),
      name: name.slice(0, 60),
      what: what.slice(0, LONGEST),
      sizes,
      ...(pick ? { source: pick.kind } : {}),
    }));

let reading: AbortController | null = null;
const change = (next: (shown: Shown) => Shown) => talks.set(({ open }) => (open ? { open: next(open) } : {}));
const putTurn = (turn: TalkTurn) =>
  change((shown) => {
    const at = shown.turns.findIndex((one) => one.id === turn.id);
    return { ...shown, turns: at < 0 ? [...shown.turns, turn] : shown.turns.with(at, turn) };
  });
const failTurn = (fault: string) =>
  change((shown) => ({
    ...shown,
    turns: shown.turns.map((turn, i) =>
      i === shown.turns.length - 1 && turn.state === 'streaming' ? { ...turn, state: 'failed', fault } : turn,
    ),
  }));

async function read(answer: Response, control: AbortController) {
  if (!answer.ok || !answer.body) {
    if (answer.status === 401) signedOut();
    throw new CallFault(answer.status, (await answer.json().catch(() => ({}))) as Partial<Trouble>);
  }
  const push = chatReader();
  const text = answer.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value } = await text.read();
    if (done || control.signal.aborted) return;
    const view = push(value);
    const { open } = talks.get();
    if (!view || !open) continue;
    if (open.id === NEW) {
      keepOpen(view.talk);
      change((shown) => ({ ...shown, id: view.talk, title: view.title }));
    } else if (open.id !== view.talk) return;
    const waiting = talks.get().open!.turns.find((turn) => turn.id === NEW);
    if (waiting) change((shown) => ({ ...shown, turns: shown.turns.filter((turn) => turn !== waiting) }));
    putTurn(view.turn);
  }
}
async function listen(request: (signal: AbortSignal) => Promise<Response>) {
  reading?.abort();
  const control = new AbortController();
  reading = control;
  try {
    const answer = await request(control.signal).catch((error) => {
      if (control.signal.aborted) throw error;
      throw new CallFault(0, {});
    });
    if (answer.status !== 204) await read(answer, control);
    if (!control.signal.aborted && isBusy(talks.get().open)) await again();
  } catch (error) {
    if (!control.signal.aborted) failTurn(faultOf(error));
  } finally {
    if (reading === control) reading = null;
  }
}
async function again() {
  const { open } = talks.get();
  if (!open || open.id === NEW) return failTurn('The connection was lost');
  const talk = await run('assistant.talk', { id: open.id });
  if (talks.get().open?.id === open.id) talks.set({ open: { id: talk.id, title: talk.title, turns: talk.turns } });
}
export const follow = (id: string) =>
  listen((signal) => fetch(at(`/api/chat/${encodeURIComponent(id)}/stream`), { signal }));

const turnOf = (from: TalkTurn['from'], parts: TalkPart[], state: TalkTurn['state'], id: string): TalkTurn => ({
  id,
  from,
  parts,
  time: Date.now(),
  state,
});
let asked = 0;
export function ask(question: string) {
  const { open, model, mode } = talks.get();
  if (isBusy(open)) return;
  const turns = [
    turnOf('user', [{ type: 'text', text: question }], 'done', `asked-${++asked}`),
    turnOf('assistant', [], 'streaming', NEW),
  ];
  const known = open && open.id !== NEW ? open.id : undefined;
  talks.set({
    open: known ? { ...open!, turns: [...open!.turns, ...turns] } : { id: NEW, title: question, turns },
  });
  const wanted = docOf('settings')?.assistant.mode ?? 'ask';
  const body: ChatInput = {
    text: question,
    widgets: offers(),
    ...(known ? { talk: known } : {}),
    ...(model ? { model } : {}),
    ...(mode ? { mode: strictest(mode, wanted) } : {}),
  };
  void listen((signal) =>
    fetch(at('/api/chat'), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    }),
  );
}
export function stop() {
  const { open } = talks.get();
  if (!open || !isBusy(open)) return;
  if (open.id === NEW) {
    reading?.abort();
    return change((shown) => ({
      ...shown,
      turns: shown.turns.map((turn) => (turn.state === 'streaming' ? { ...turn, state: 'stopped' } : turn)),
    }));
  }
  void run('assistant.stop', { id: open.id }).catch(() => {});
}
export async function openTalk(id: string) {
  const head = entryOf('talks', id);
  const shown = { id, title: head?.title ?? '', turns: [] };
  if (head) talks.set({ open: shown });
  keepOpen(id);
  try {
    const talk = await run('assistant.talk', { id });
    if (head && talks.get().open?.id !== id) return;
    talks.set({ open: { id, title: talk.title, turns: talk.turns } });
    if (talk.state === 'streaming') void follow(id);
  } catch {
    keepOpen(null);
    if (talks.get().open?.id === id) talks.set({ open: null });
  }
}
export function closeTalk() {
  if (!talks.get().open) return;
  reading?.abort();
  reading = null;
  keepOpen(null);
  talks.set({ open: null });
}
export function returnToTalk() {
  if (last && !talks.get().open && inside()) void openTalk(last);
}
