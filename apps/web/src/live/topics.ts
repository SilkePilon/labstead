import type { Collections, Documents, LiveMessage } from '@labstead/protocol';

export type ListTopic = keyof Collections & string;
export type DocTopic = keyof Documents & string;
type Entry = { id: string };

interface Topic {
  ready: boolean;
  entries: Map<string, Entry>;
  list: readonly Entry[];
  doc: unknown;
  held: Set<string>;
  listeners: Set<() => void>;
}
const topics = new Map<string, Topic>();
const nothing: readonly Entry[] = [];
const topicOf = (name: string): Topic => {
  let topic = topics.get(name);
  if (!topic) {
    topic = { ready: false, entries: new Map(), list: nothing, doc: undefined, held: new Set(), listeners: new Set() };
    topics.set(name, topic);
  }
  return topic;
};

const KEEP_MS = 15_000;
type Want = (name: string, on: boolean) => void;
let want: Want = () => {};
const leaving = new Map<string, ReturnType<typeof setTimeout>>();
export const onWant = (run: Want) => void (want = run);

export function follow(name: string, run: () => void) {
  const topic = topicOf(name);
  if (!topic.listeners.size) {
    clearTimeout(leaving.get(name));
    leaving.delete(name);
    want(name, true);
  }
  topic.listeners.add(run);
  return () => {
    topic.listeners.delete(run);
    if (topic.listeners.size) return;
    const leave = () => {
      leaving.delete(name);
      topic.ready = false;
      want(name, false);
    };
    clearTimeout(leaving.get(name));
    leaving.set(name, setTimeout(leave, KEEP_MS));
  };
}

const tell = (topic: Topic) => {
  for (const run of [...topic.listeners]) run();
};
const settle = (topic: Topic) => {
  topic.list = [...topic.entries.values()];
  topic.ready = true;
  tell(topic);
};

export function receive(message: LiveMessage) {
  if (message.topic === 'pulse' || message.topic === 'hello') return;
  const topic = topicOf(message.topic);
  if ('doc' in message) {
    topic.doc = message.doc;
    topic.ready = true;
    return tell(topic);
  }
  const { reset, set = [], gone = [] } = message as { reset?: boolean; set?: Entry[]; gone?: string[] };
  if (reset) {
    const kept = [...topic.held].flatMap((id) => topic.entries.get(id) ?? []);
    topic.entries = new Map(set.map((entry) => [entry.id, entry]));
    for (const entry of kept) topic.entries.set(entry.id, entry);
  } else {
    for (const entry of set) if (!topic.held.has(entry.id)) topic.entries.set(entry.id, entry);
    for (const id of gone) if (!topic.held.has(id)) topic.entries.delete(id);
  }
  settle(topic);
}

export const listOf = <T extends ListTopic>(name: T) => topicOf(name).list as readonly Collections[T][];
export const entryOf = <T extends ListTopic>(name: T, id: string) =>
  topicOf(name).entries.get(id) as Collections[T] | undefined;
export const docOf = <T extends DocTopic>(name: T) => topicOf(name).doc as Documents[T] | undefined;
export const isReady = (name: string) => topicOf(name).ready;

export function fill<T extends ListTopic>(name: T, entries: readonly Collections[T][]) {
  const topic = topicOf(name);
  topic.entries = new Map((entries as readonly Entry[]).map((entry) => [entry.id, entry]));
  settle(topic);
}
export function put<T extends ListTopic>(name: T, entry: Collections[T]) {
  const topic = topicOf(name);
  topic.entries.set((entry as Entry).id, entry as Entry);
  settle(topic);
}
export function take(name: ListTopic, id: string) {
  const topic = topicOf(name);
  topic.entries.delete(id);
  settle(topic);
}
export function setDoc<T extends DocTopic>(name: T, doc: Documents[T]) {
  const topic = topicOf(name);
  topic.doc = doc;
  topic.ready = true;
  tell(topic);
}
export const hold = (name: ListTopic, id: string) => void topicOf(name).held.add(id);
export const release = (name: ListTopic, id: string) => void topicOf(name).held.delete(id);

export function forgetAll() {
  for (const topic of topics.values()) {
    Object.assign(topic, { ready: false, entries: new Map(), list: nothing, doc: undefined });
    topic.held.clear();
  }
}
