import type { Value } from '@labstead/sandbox';
import { hash } from './hash.ts';
import { fetchJson, fetchRaw, openEvents } from './http/index.ts';
import { openSocket } from './http/socket.ts';
import { openUpgrade } from './http/upgrade.ts';
import { publish, subscribe } from './mqtt.ts';
import { openTcp } from './net/tcp.ts';
import { sendUdp } from './net/udp.ts';
import { snmpGet, snmpWalk } from './snmp.ts';
import { sshRead, sshRun, sshShell, sshStream, sshWrite } from './ssh/index.ts';
import type { Work } from './work.ts';
import { editText, parseYaml, writeYaml } from './yaml/index.ts';

// biome-ignore lint/suspicious/noExplicitAny: every call has its own arguments
export type Run = (work: Work, ...args: any[]) => Promise<Value> | Value;

const none = (_done: unknown): null => null;

export const calls: Record<string, Run> = {
  'http.json': fetchJson,
  'http.fetch': fetchRaw,
  'http.events': openEvents,
  'http.socket': openSocket,
  'http.upgrade': openUpgrade,

  tcp: openTcp,
  udp: sendUdp,
  'mqtt.subscribe': subscribe,
  'mqtt.publish': publish,
  'snmp.get': snmpGet,
  'snmp.walk': snmpWalk,

  'ssh.run': sshRun,
  'ssh.stream': sshStream,
  'ssh.shell': sshShell,
  'ssh.read': sshRead,
  'ssh.write': sshWrite,

  'yaml.parse': (_work, text, options) => parseYaml(text, options),
  'yaml.write': (_work, value) => writeYaml(value),
  'yaml.edit': (_work, text, edits) => editText(text, edits),
  hash: (work, kind, text, options) => hash(work.vault, kind, text, options),
  secretSize: ({ vault }, name) => Buffer.byteLength(vault.value(name)),

  items: ({ context }, kind, filter) => context.callbacks.items(kind, filter),
  publish: ({ context }, items) => none(context.callbacks.publish(items)),
  refresh: ({ context }, collector) => none(context.callbacks.refresh(collector ?? undefined)),
  'keep.get': async ({ context }, key) => (await context.callbacks.keep.get(key)) as Value,
  'keep.set': async ({ context }, key, value) => none(await context.callbacks.keep.set(key, value)),
  'keep.delete': async ({ context }, key) => none(await context.callbacks.keep.delete(key)),
  'git.tree': ({ context, signal }, repo, options) =>
    context.callbacks.git.tree(repo, options, signal) as Promise<Value>,
  'git.read': ({ context, signal }, repo, path, ref) =>
    context.callbacks.git.read(repo, path, ref ?? undefined, signal),
  step: ({ context }, text, done) => none(context.callbacks.step(text, done ?? undefined)),
  note: ({ context }, text) => none(context.callbacks.note(text)),
  print: ({ context, redactor }, text, level) =>
    none(
      context.callbacks.print(redactor.text(String(text)), level === 'warn' || level === 'error' ? level : undefined),
    ),
  act: ({ context, signal }, action, target, input) =>
    context.callbacks.act(action, target, input, signal) as Promise<Value>,
  run: async ({ context, signal }, target, command, options) => ({
    ...(await context.callbacks.run(target, command, options, signal)),
  }),
  stream: ({ context, signal }, target, command, options) => context.callbacks.stream(target, command, options, signal),
  read: ({ context, signal }, target, path) => context.callbacks.read(target, path, signal),
  write: async ({ context, signal }, target, path, data) =>
    none(await context.callbacks.write(target, path, data, signal)),
};
