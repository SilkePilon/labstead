import { type FileFault, type Settings, type SettingsPatch, settingsSchema } from '@labstead/protocol';
import type { Core, FileRead, FileSection, SettingsStore, Who } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { firstSettings, knownZone } from './defaults.ts';
import { readDocument, writeDocument } from './file/document.ts';
import { generalSections } from './file/general.ts';
import { repair } from './repair.ts';

export interface OwnSettings extends SettingsStore {
  state(name: string): string | null;
  remember(name: string, value: string | null): void;
  ready(): boolean;
  finish(): void;
  text(): string;
  check(text: string): { faults: FileFault[]; changes: string[] };
  apply(text: string, who: Who): Promise<{ faults: FileFault[] }>;
}
const order = [
  'name',
  'assistant',
  'save_changes',
  'metrics',
  'website_icons',
  'units',
  'look',
  'attention',
  'names',
  'plugins',
  'pages',
];
const place = (key: string) => (order.indexOf(key) + order.length + 1) % (order.length + 1);

export const mergeSettings = (now: Settings, patch: SettingsPatch): Settings => {
  const next: Record<string, unknown> = { ...now };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const before = next[key];
    next[key] =
      typeof value === 'object' && typeof before === 'object'
        ? { ...before, ...Object.fromEntries(Object.entries(value).filter(([, one]) => one !== undefined)) }
        : value;
  }
  return next as Settings;
};

export const createSettings = (core: Core): OwnSettings => {
  const { db } = core;
  const log = core.log('settings');
  db.migrate([
    {
      id: 'settings-1',
      sql: 'CREATE TABLE settings_state (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;',
    },
  ]);
  const state = (name: string) =>
    db.get<{ value: string }>('SELECT value FROM settings_state WHERE name = ?', name)?.value ?? null;
  const remember = (name: string, value: string | null) => {
    if (value === null) db.run('DELETE FROM settings_state WHERE name = ?', name);
    else
      db.run(
        'INSERT INTO settings_state (name, value) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET value = excluded.value',
        name,
        value,
      );
  };
  const load = (): Settings => {
    const stored = state('settings');
    if (!stored) return firstSettings();
    let value: unknown = null;
    try {
      value = JSON.parse(stored);
    } catch (error) {
      log.warn('The stored settings could not be read, the defaults are used', { error });
    }
    const fixed = repair(settingsSchema, value, firstSettings());
    if (!knownZone(fixed.value.units.timeZone)) {
      fixed.value.units.timeZone = firstSettings().units.timeZone;
      fixed.repaired.push('units.timeZone');
    }
    if (fixed.repaired.length) {
      log.warn('Some stored settings were not valid and are back to their default', {
        settings: fixed.repaired.join(', '),
      });
      remember('settings', JSON.stringify(fixed.value));
    }
    return fixed.value;
  };
  let now = load();

  const store: OwnSettings = {
    state,
    remember,
    get: () => now,
    save(patch) {
      const read = settingsSchema.safeParse(mergeSettings(now, patch));
      if (!read.success) {
        const issue = read.error.issues[0]!;
        throw new Problem(422, 'settings', `The setting ${issue.path.join('.')} is not valid: ${issue.message}`);
      }
      if (!knownZone(read.data.units.timeZone))
        throw new Problem(422, 'settings', `"${read.data.units.timeZone}" is not a time zone`);
      const before = now;
      remember('settings', JSON.stringify(read.data));
      now = read.data;
      core.bus.emit('settings', { settings: now, before });
      return now;
    },
    section(section) {
      if (sections.has(section.key)) throw new Error(`Two parts write the section ${section.key}`);
      sections.set(section.key, section);
    },
    ready: () => state('setup') === 'done',
    finish: () => remember('setup', 'done'),
    text: () =>
      writeDocument(Object.fromEntries(sorted().map((section) => [section.key, section.write()])), state('file')),
    check(text) {
      const { faults, reads } = read(text);
      return { faults, changes: faults.length ? [] : reads.flatMap((one) => one.changes) };
    },
    async apply(text, who) {
      const { faults, reads } = read(text);
      if (faults.length) return { faults };
      for (const one of reads) await one.apply(who);
      remember('file', text);
      return { faults: [] };
    },
  };
  const sections = new Map<string, FileSection>(
    generalSections(core, store.save).map((section) => [section.key, section]),
  );
  const sorted = () => [...sections.values()].sort((a, b) => place(a.key) - place(b.key));
  const read = (text: string): { faults: FileFault[]; reads: FileRead[] } => {
    const file = readDocument(text);
    if (file.faults.length) return { faults: file.faults, reads: [] };
    const faults = Object.keys(file.values)
      .filter((key) => !sections.has(key))
      .map((key) => ({ line: file.line(key), text: `Unknown setting “${key}”` }));
    const reads = sorted().map((section) => {
      try {
        return section.read(file.values[section.key], file.line);
      } catch (error) {
        return { faults: [{ line: file.line(section.key), text: messageOf(error) }], changes: [], apply() {} };
      }
    });
    return { faults: [...faults, ...reads.flatMap((one) => one.faults)].sort((a, b) => a.line - b.line), reads };
  };
  return store;
};
