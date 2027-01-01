import { watch as watchFile } from 'node:fs';
import { resolve } from 'node:path';
import { inspect, parseArgs } from 'node:util';
import type { FieldInfo, Json } from '@labstead/sdk';
import { type BuiltFolder, createBuilder } from '../build/index.ts';
import { KitError } from '../error.ts';
import type { Collection, Stage } from '../stage/stage.ts';
import { RecordingNetwork } from '../test/recorder.ts';
import { Redactor } from '../test/redact.ts';
import { tryPlugin } from '../try/index.ts';
import { bad, line, look, pathOf, quiet, tell, title } from './print.ts';

export const usage = `pnpm plugin try <name or path> [options]

Runs one plugin in a real box against a real address and prints what it collects.

  --field name=value      A field of the connection. Repeat for more. @file reads a file, $NAME a variable
  --setting name=value    A setting of the plugin
  --only collector        Run only this collector. Repeat for more
  --watch                 Stay open: run every collector on its interval, start again when a file changes
  --action id[:item]      Run an action, for example restart:jellyfin, or restart:part:jellyfin when it works on several kinds
  --question id[:item]    Ask a question
  --input name=value      An input for the action or question
  --logs kind:item        Read logs, with --follow until Ctrl C
  --call path             Call any function, for example history.read, with --args '<JSON>'
  --record file.json      Save all answers as a fixture for tests, without secrets, addresses and names
  --hide name             Another name that may not be in the fixture. Repeat for more
  --any-certificate       Accept every certificate
  --json                  Print everything as JSON
  --full                  Print every field of every item`;

const options = {
  field: { type: 'string', multiple: true, default: [] as string[] },
  setting: { type: 'string', multiple: true, default: [] as string[] },
  input: { type: 'string', multiple: true, default: [] as string[] },
  only: { type: 'string', multiple: true, default: [] as string[] },
  hide: { type: 'string', multiple: true, default: [] as string[] },
  watch: { type: 'boolean', default: false },
  follow: { type: 'boolean', default: false },
  json: { type: 'boolean', default: false },
  full: { type: 'boolean', default: false },
  'any-certificate': { type: 'boolean', default: false },
  action: { type: 'string' },
  question: { type: 'string' },
  logs: { type: 'string' },
  call: { type: 'string' },
  args: { type: 'string' },
  record: { type: 'string' },
} as const;
type Values = ReturnType<typeof parseArgs<{ options: typeof options; allowPositionals: true }>>['values'];

async function readValue(text: string): Promise<string> {
  if (text.startsWith('@')) return (await import('node:fs/promises')).readFile(text.slice(1), 'utf8');
  if (/^\$[A-Z_][A-Z0-9_]*$/.test(text)) {
    const value = process.env[text.slice(1)];
    if (value === undefined) throw new KitError(`The variable ${text} is not set`);
    return value;
  }
  return text;
}

async function readPairs(list: string[]): Promise<Record<string, string>> {
  const pairs = list.map(async (pair) => {
    const at = pair.indexOf('=');
    if (at < 1) throw new KitError(`"${pair}" has no value`, 'Write name=value');
    return [pair.slice(0, at), await readValue(pair.slice(at + 1))] as const;
  });
  return Object.fromEntries(await Promise.all(pairs));
}

const asJson = (text: string): Json => {
  try {
    return JSON.parse(text) as Json;
  } catch {
    return text;
  }
};
const typed = (pairs: Record<string, string>) =>
  Object.fromEntries(Object.entries(pairs).map(([key, value]) => [key, asJson(value)]));

function splitTarget(text: string): [id: string, target: string | undefined] {
  const at = text.indexOf(':');
  return at < 0 ? [text, undefined] : [text.slice(0, at), text.slice(at + 1)];
}

const show = (value: unknown) =>
  inspect(value, { depth: 6, colors: process.stdout.isTTY, maxArrayLength: 20, breakLength: 110 });

function checkFields(built: BuiltFolder, fields: Record<string, string>): void {
  const known = (built.plugin.connect?.fields ?? {}) as Record<string, FieldInfo>;
  for (const name of Object.keys(fields)) {
    if (!(name in known))
      throw new KitError(`There is no field "${name}"`, `There are ${Object.keys(known).join(', ') || 'none'}`);
  }
  const open = Object.entries(known).filter(
    ([name, field]) => !field.optional && field.default === undefined && !(name in fields),
  );
  if (open.length > 0) {
    throw new KitError(
      `${built.plugin.name} needs ${open.map(([name]) => name).join(' and ')}`,
      `Add ${open.map(([name]) => `--field ${name}=...`).join(' ')}`,
    );
  }
}

const common = new Set(['id', 'name', 'kind', 'from', 'seen']);
function shortItem(item: Record<string, unknown>, facts: string[]): string {
  const keys =
    facts.length > 0
      ? facts
      : Object.keys(item)
          .filter((key) => !common.has(key))
          .slice(0, 4);
  const parts = keys.filter((key) => item[key] !== undefined).map((key) => `${key} ${show(item[key])}`);
  return `  ${String(item.id).padEnd(28)} ${String(item.name ?? '').padEnd(28)} ${parts.join('  ')}`;
}

function printCollection(
  { collector, took, items, problems, error }: Collection,
  stage: Stage,
  full: boolean,
): boolean {
  const counts = Object.entries(items).map(([key, list]) => `${list.length} ${key}`);
  title(`${collector}  ${error === undefined ? counts.join(', ') || 'nothing' : 'failed'}  ${Math.round(took)} ms`);
  if (error !== undefined) {
    bad(`  ${tell(error)}`);
    if (error instanceof Error && error.stack) quiet(error.stack.split('\n').slice(1, 6).join('\n'));
    return false;
  }
  for (const [key, list] of Object.entries(items)) {
    const kind = stage.built.plugin.provides?.[key];
    const facts = [...new Set([kind?.state, ...(kind?.facts ?? [])])].filter((fact) => fact !== undefined);
    if (Object.keys(items).length > 1) quiet(`  ${key}`);
    for (const item of list) line(full ? `  ${show(item)}` : shortItem(item, facts));
  }
  for (const { level, where, text, fix } of problems.slice(0, 40))
    (level === 'error' ? bad : look)(`  ${where}: ${text}${fix ? `. ${fix}` : ''}`);
  if (problems.length > 40) look(`  ${problems.length - 40} more`);
  return problems.every(({ level }) => level !== 'error');
}

async function collect(stage: Stage, values: Values): Promise<boolean> {
  const only = values.only ?? [];
  const list = only.length > 0 ? await Promise.all(only.map((id) => stage.collect(id))) : await stage.collectAll();
  if (values.json) {
    line(
      JSON.stringify(
        list.map(({ error, ...rest }) => ({ ...rest, ...(error === undefined ? {} : { error: tell(error) }) })),
        null,
        2,
      ),
    );
    return list.every(({ error }) => error === undefined);
  }
  return list.map((collection) => printCollection(collection, stage, values.full ?? false)).every(Boolean);
}

async function printLogs(stage: Stage, values: Values, signal: AbortSignal): Promise<void> {
  const [kind, id = ''] = splitTarget(values.logs!);
  const query = { lines: 50, follow: values.follow ?? false };
  for await (const entry of stage.logs(kind, id, query, signal)) {
    line(entry.time ? new Date(entry.time).toISOString() : '', entry.level ?? '', entry.from ?? '', entry.text);
  }
}

async function runOnce(stage: Stage, values: Values, signal: AbortSignal): Promise<boolean> {
  const input = typed(await readPairs(values.input ?? []));
  const asks = values.action ?? values.question ?? values.logs ?? values.call;
  const { connect } = stage.built.plugin;
  if (connect) title(`Connected  ${Object.values(await stage.test()).join(', ')}`);
  if (asks === undefined) return collect(stage, values);
  const list = await stage.collectAll();
  for (const { collector, error } of list) if (error !== undefined) look(`${collector}: ${tell(error)}`);
  if (values.action !== undefined) {
    const { result, notes } = await stage.act(...splitTarget(values.action), input);
    title(`${values.action} done`);
    for (const note of notes) line(`  ${note}`);
    if (result !== undefined && result !== null) line(show(result));
  }
  if (values.question !== undefined) {
    const [id, target] = splitTarget(values.question);
    line(show(await stage.ask(id, target, input)));
  }
  if (values.logs !== undefined) await printLogs(stage, values, signal);
  if (values.call !== undefined) {
    const answer = await stage.call(values.call.split('.'), values.args === undefined ? [] : [JSON.parse(values.args)]);
    if (typeof answer === 'object' && answer !== null && Symbol.asyncIterator in answer) {
      for await (const part of answer as AsyncIterable<unknown>) line(show(part));
    } else line(show(answer));
  }
  return true;
}

const units: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
const intervalOf = (every: string) => Number.parseInt(every, 10) * units[every.at(-1)!]!;

async function stay(stage: Stage, values: Values, signal: AbortSignal): Promise<void> {
  const only = values.only ?? [];
  const collectors = Object.entries(stage.built.plugin.collect ?? {}).filter(
    ([id]) => only.length === 0 || only.includes(id),
  );
  const timers = collectors.map(([id, { every }]) =>
    setInterval(async () => printCollection(await stage.collect(id), stage, values.full ?? false), intervalOf(every)),
  );
  signal.addEventListener('abort', () => timers.forEach(clearInterval), { once: true });
  if (stage.built.plugin.watch)
    stage.watch(signal).catch((error: unknown) => signal.aborted || bad(`watch: ${tell(error)}`));
  await new Promise((done) => signal.addEventListener('abort', done, { once: true }));
}

async function session(built: BuiltFolder, values: Values, signal: AbortSignal): Promise<boolean> {
  const fields = await readPairs(values.field ?? []);
  checkFields(built, fields);
  const known = (built.plugin.connect?.fields ?? {}) as Record<string, FieldInfo>;
  const secrets = Object.entries(fields).filter(([name]) => known[name]?.type === 'secret');
  const hosts = Object.entries(fields)
    .filter(([name]) => known[name]?.type === 'address')
    .map(([, address]) => URL.parse(address)?.hostname || address);
  const redactor = new Redactor({ secrets: secrets.map(([, value]) => value), hosts, names: values.hide ?? [] });
  let recorder: RecordingNetwork | undefined;
  const refreshing = new Set<Promise<void>>();
  const refresh = async (id: string | undefined) => {
    const list = id === undefined ? await stage.collectAll() : [await stage.collect(id)];
    for (const collection of list) printCollection(collection, stage, values.full ?? false);
  };
  const stage: Stage = await tryPlugin({
    built,
    fields,
    settings: typed(await readPairs(values.setting ?? [])) as Record<string, Json>,
    anyCertificate: values['any-certificate'] ?? false,
    wrap: (network) => (values.record === undefined ? network : (recorder = new RecordingNetwork(network, redactor))),
    onLog: ({ level, text }) => quiet(`[${level}] ${text}`),
    onStep: (text, done) => line(`  ${text}${done === undefined ? '' : ` ${Math.round(done)}%`}`),
    onPrint: (text) => {
      for (const one of text.split('\n').filter(Boolean)) line(`  | ${one}`);
    },
    onPublish: (collection) => printCollection(collection, stage, values.full ?? false),
    onRefresh: (id) => {
      const work = refresh(id)
        .catch((error: unknown) => bad(tell(error)))
        .finally(() => refreshing.delete(work));
      refreshing.add(work);
    },
    onSeen: (place, fingerprint) => quiet(`First visit to ${place}, fingerprint ${fingerprint}`),
  });
  try {
    const fine = await runOnce(stage, values, signal);
    if (values.watch) await stay(stage, values, signal);
    while (refreshing.size > 0) await Promise.all(refreshing);
    const { memoryBytes, busyMs, calls } = stage.usage;
    if (!values.json)
      quiet(`Box: ${(memoryBytes / 2 ** 20).toFixed(1)} MB, ${Math.round(busyMs)} ms busy, ${calls} calls`);
    return fine;
  } finally {
    await stage.close();
    if (recorder && values.record !== undefined) {
      const path = resolve(values.record);
      await recorder.save(path, `${built.plugin.name}, recorded ${new Date().toISOString().slice(0, 10)}`);
      look(`${recorder.size} answers saved in ${path}. Read the file before it is committed`);
    }
  }
}

async function changed(files: string[], signal: AbortSignal): Promise<void> {
  const { promise, resolve: done } = Promise.withResolvers<void>();
  const watchers = files.map((file) => watchFile(file, () => setTimeout(done, 80)));
  signal.addEventListener('abort', () => done(), { once: true });
  await promise;
  for (const watcher of watchers) watcher.close();
}

export async function run(args: string[]): Promise<number> {
  const { values, positionals } = parseArgs({ args, options, allowPositionals: true });
  const [name] = positionals;
  if (name === undefined)
    throw new KitError(
      'Which plugin?',
      'For example: pnpm plugin try docker --field address=unix:///var/run/docker.sock',
    );
  const stop = new AbortController();
  process.once('SIGINT', () => stop.abort());
  const builder = createBuilder();
  try {
    for (;;) {
      const built = await builder.build(pathOf(name));
      const round = new AbortController();
      const signal = AbortSignal.any([stop.signal, round.signal]);
      const working = session(built, values, signal).catch((error: unknown) => {
        if (!stop.signal.aborted) bad(tell(error));
        return stop.signal.aborted;
      });
      if (!values.watch) return (await working) ? 0 : 1;
      await changed(built.files, stop.signal);
      round.abort();
      await working;
      if (stop.signal.aborted) return 0;
      title('\nChanged, starting again');
    }
  } finally {
    await builder.close();
  }
}
