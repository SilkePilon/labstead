import type { LiveMessage } from '@labstead/protocol';
import { signal } from '../state/signal';
import { at } from './base';
import { ask, CallFault, signedOut } from './call';
import { heard as heardBuild } from './fresh';
import { setServerTime } from './time';
import { onWant, receive } from './topics';

export const line = signal<{ state: 'opening' | 'open' | 'lost' }>({ state: 'opening' });

const WAITS = [500, 1000, 2000, 4000, 8000, 15_000, 30_000];
const SILENCE = 60_000;
const SHOW_LOST = 3000;
const SLEEP = 5 * 60_000;

const wanted = new Set<string>();
let sent = new Set<string>();
let source: EventSource | null = null;
let client: string | null = null;
let tries = 0;
let running = false;
const timers: Record<string, ReturnType<typeof setTimeout> | undefined> = {};
const later = (name: string, run: () => void, ms: number) => {
  clearTimeout(timers[name]);
  timers[name] = setTimeout(run, ms);
};
const never = (...names: string[]) => {
  for (const name of names) clearTimeout(timers[name]);
};

onWant((name, on) => {
  if (on) wanted.add(name);
  else wanted.delete(name);
  later('flush', flush, 15);
});

async function flush() {
  if (!client) return;
  const add = [...wanted].filter((name) => !sent.has(name));
  const drop = [...sent].filter((name) => !wanted.has(name));
  if (!add.length && !drop.length) return;
  const to = client;
  sent = new Set(wanted);
  try {
    await ask(`/api/live/${to}`, { add, drop });
  } catch (error) {
    if (to === client && !(error instanceof CallFault && error.status === 401)) fail();
  }
}

function fail() {
  source?.close();
  source = null;
  client = null;
  never('silence');
  if (!running) return;
  if (line.get().state === 'open') {
    line.set({ state: 'opening' });
    later('lost', () => line.set({ state: 'lost' }), SHOW_LOST);
  } else if (line.get().state === 'opening' && tries === 2) line.set({ state: 'lost' });
  const wait = WAITS[Math.min(tries++, WAITS.length - 1)]!;
  later('retry', retry, wait * (0.8 + Math.random() * 0.4));
}

async function retry() {
  if (tries > 1) {
    try {
      const boot = await ask<{ state: string }>('/api/boot', undefined, 'GET');
      if (boot.state !== 'ready' && boot.state !== 'setup') return signedOut();
    } catch {
      if (!running) return;
    }
  }
  if (running && !source) connect();
}

function connect() {
  never('retry');
  source?.close();
  const own = new EventSource(at('/api/live'));
  source = own;
  const heard = () => later('silence', fail, SILENCE);
  heard();
  own.onerror = () => own === source && fail();
  own.onmessage = (event) => {
    if (own !== source) return;
    heard();
    const message = JSON.parse(event.data) as LiveMessage;
    if (message.topic === 'hello' && 'client' in message) {
      client = message.client;
      heardBuild(message.build);
      sent = new Set();
      tries = 0;
      never('lost');
      line.set({ state: 'open' });
      return void flush();
    }
    if (message.topic === 'pulse' && 'time' in message) setServerTime(message.time);
    else receive(message);
  };
}

const wake = () => {
  if (document.visibilityState === 'hidden') return later('sleep', sleep, SLEEP);
  never('sleep');
  if (running && !source) {
    tries = 0;
    connect();
  }
};
function sleep() {
  never('retry', 'lost', 'silence');
  source?.close();
  source = null;
  client = null;
}

export function openLine() {
  if (running) return;
  running = true;
  connect();
  document.addEventListener('visibilitychange', wake);
  addEventListener('online', wake);
}
export function closeLine() {
  running = false;
  sleep();
  sent = new Set();
  tries = 0;
  line.set({ state: 'opening' });
  document.removeEventListener('visibilitychange', wake);
  removeEventListener('online', wake);
}
