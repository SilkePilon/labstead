import { describe, expect, it } from 'vitest';
import type { FieldInfo } from '../src/fields.ts';
import { isMeasured } from '../src/fields.ts';
import { icons } from '../src/icons.ts';
import { type Kind, permissionsOf } from '../src/kind.ts';
import { standardKinds } from '../src/kinds/index.ts';

const reserved = ['id', 'name', 'link', 'logo', 'app', 'machine', 'kind', 'from', 'seen'];
const states = new Set([
  ...['Running', 'Starting', 'Stopped', 'Down', 'Online', 'Offline', 'Blocked', 'Succeeded', 'Failed', 'Scheduled'],
  ...['Review required', 'Ready to install', 'Installing', 'Installed', 'Rolling back', 'Rolled back', 'Skipped'],
  ...['Synced', 'Syncing', 'Out of sync', 'Paused', 'Healthy', 'Degraded', 'Rebuilding'],
  ...['Pending approval', 'Approved', 'Declined'],
  ...['Open', 'Overdue', 'Completed'],
  ...['Detected', 'Released'],
]);
const kinds: Record<string, Kind> = standardKinds;

it('shows guests only what is not personal', () => {
  const guarded = Object.values(kinds).filter((kind) => !permissionsOf(kind).includes('status'));
  expect(guarded.map((kind) => kind.id).sort()).toEqual([
    'agent',
    'camera',
    'device',
    'download',
    'folder',
    'logError',
    'request',
    'route',
    'signIn',
    'stream',
    'threat',
    'todo',
  ]);
  for (const kind of guarded) expect(permissionsOf(kind), kind.id).toContain('logs');
});

describe.each(Object.entries(kinds))('%s', (key, kind) => {
  const fields: Record<string, FieldInfo> = kind.fields;
  const all = (list: Record<string, FieldInfo>): [string, FieldInfo, Record<string, FieldInfo>][] =>
    Object.entries(list).flatMap(([id, field]) => [[id, field, list], ...(field.fields ? all(field.fields) : [])]);

  it('has sound fields', () => {
    expect(kind.id).toBe(key);
    expect(icons).toContain(kind.icon);
    expect(Object.keys(fields).filter((id) => reserved.includes(id))).toEqual([]);
    for (const [id, field, list] of all(fields)) {
      if (field.history) expect(isMeasured(field), id).toBe(true);
      if (field.counter) expect(field.history, id).toBe(true);
      if (field.of) expect(list, id).toHaveProperty(field.of);
      if (field.kind) expect(kinds, id).toHaveProperty(field.kind);
      for (const state of Object.values(field.states ?? {})) expect(states, id).toContain(state.label);
    }
  });
  it('only names fields that exist', () => {
    for (const id of [...(kind.facts ?? []), ...(kind.same?.sure ?? []), ...(kind.same?.likely ?? [])])
      expect(fields).toHaveProperty(id);
    if (kind.state) expect(fields[kind.state]?.type).toBe('state');
  });
  it('has rules that can work', () => {
    for (const [id, rule] of Object.entries(kind.watch ?? {})) {
      const field = fields[rule.field]!;
      expect(field, id).toBeDefined();
      if (field.states) for (const state of rule.is ?? []) expect(field.states, id).toHaveProperty(state);
      if (rule.within) expect(field.of, id).toBeDefined();
      if (rule.fix) expect(kind.actions, id).toHaveProperty(rule.fix);
      for (const [, name] of `${rule.title} ${rule.why ?? ''}`.matchAll(/\{(\w+)\}/g))
        expect(['name', ...Object.keys(fields)], id).toContain(name);
    }
  });
  it('has actions with the right words', () => {
    for (const [id, action] of Object.entries(kind.actions ?? {})) {
      expect(action.busy, id).toMatch(/^[A-Z].*…$/);
      expect(action.done, id).toMatch(/^[A-Z].*[^.…]$/);
      expect(icons, id).toContain(action.icon);
      if (action.confirm) expect(action.confirm, id).toMatch(/\?$/);
      if (action.strong) expect(action.confirm, id).toBeTruthy();
    }
  });
});
