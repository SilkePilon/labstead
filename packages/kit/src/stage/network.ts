import type { HostCall, Value } from '@labstead/sandbox';
import type { Json, RunOptions, RunResult } from '@labstead/sdk';

export type StageCall = Pick<HostCall, 'box' | 'name' | 'args' | 'signal' | 'scope'>;

export interface Callbacks {
  items(kind: string, filter: { can?: string; app?: string; machine?: string }): Promise<Json[]>;
  publish(items: Record<string, unknown>): void;
  refresh(collector: string | undefined): void;
  keep: {
    get(key: string): Promise<Json | undefined>;
    set(key: string, value: Json): Promise<void>;
    delete(key: string): Promise<void>;
  };
  git: {
    tree(repo: string, options: { ref?: string; path?: string }): Promise<{ path: string; size: number }[]>;
    read(repo: string, path: string, ref: string | undefined): Promise<string>;
  };
  step(text: string, done: number | undefined): void;
  note(text: string): void;
  print(text: string, level: 'warn' | 'error' | undefined): void;
  act(action: string, target: string, input: Record<string, Json>): Promise<Json>;
  run(target: string, command: string, options: RunOptions): Promise<RunResult>;
  stream(target: string, command: string): AsyncIterable<{ out: string } | { err: string } | { code: number }>;
  read(target: string, path: string): Promise<Uint8Array>;
  write(target: string, path: string, data: string | Uint8Array): Promise<void>;
}

export interface Network {
  ask(call: StageCall, callbacks: Callbacks): Promise<Value>;
  close(): void | Promise<void>;
}

type Answer = (callbacks: Callbacks, ...args: never[]) => unknown;
const own: Record<string, Answer> = {
  items: ({ items }, kind: string, filter: object) => items(kind, filter),
  publish: ({ publish }, items: Record<string, unknown>) => publish(items),
  refresh: ({ refresh }, collector: string | null) => refresh(collector ?? undefined),
  'keep.get': ({ keep }, key: string) => keep.get(key),
  'keep.set': ({ keep }, key: string, value: Json) => keep.set(key, value),
  'keep.delete': ({ keep }, key: string) => keep.delete(key),
  step: ({ step }, text: string, done: number | null) => step(text, done ?? undefined),
  note: ({ note }, text: string) => note(text),
  print: ({ print }, text: string, level: 'warn' | 'error' | null) => print(text, level ?? undefined),
  act: ({ act }, action: string, target: string, input: Record<string, Json>) => act(action, target, input),
  run: ({ run }, target: string, command: string, options: RunOptions | null) => run(target, command, options ?? {}),
  stream: ({ stream }, target: string, command: string) => stream(target, command),
  read: ({ read }, target: string, path: string) => read(target, path),
  write: ({ write }, target: string, path: string, data: string | Uint8Array) => write(target, path, data),
};

export const isOwn = (name: string) => Object.hasOwn(own, name);
export const answerOwn = async (call: StageCall, callbacks: Callbacks): Promise<Value> =>
  (await own[call.name]!(callbacks, ...(call.args as never[]))) as Value;
