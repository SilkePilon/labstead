import { describe, expect, test } from 'vitest';
import { assess, type Pending, type Scene } from '../../src/updates/checks/index.ts';
import type { Machine, Offer, Platform } from '../../src/updates/types.ts';
import { wantedImage } from './tools.ts';

const now = Date.UTC(2027, 0, 1);
const machine = (id: string, arch: string, more: object = {}) =>
  ({
    id,
    name: id,
    kind: 'machine',
    arch,
    state: 'online',
    diskSize: 500e9,
    diskUsed: 100e9,
    ...more,
  }) as unknown as Machine;
const noSignals = { breaking: [], fixes: [], data: false, rights: false, settings: [] };
const offer = (image: string, tag: string, more: Partial<Offer> = {}): Offer => ({
  ...{ lane: 'small', size: 'patch', tag, installed: '1.0.0', available: tag, releasedAt: now, seenAt: now },
  images: [
    { source: image, image: `${image}:${tag}`, tag, digest: 'sha256:1', archs: ['amd64', 'arm64'], download: 50e6 },
  ],
  notes: { text: [], releases: 1, signals: noSignals },
  lostEnv: [],
  aboveLatest: false,
  ...more,
});
const pending = (image: string, from: string, to: string, more: Partial<Offer> = {}): Pending => {
  const one = offer(image, to, { installed: from, ...more });
  return {
    ...{ id: 'app', tracked: 'app', target: { kind: 'app', id: 'app', name: 'App' }, type: 'app', lane: 'small' },
    ...{ size: one.size, installed: from, available: to, releasedAt: now, seenAt: now, notes: one.notes },
    wanted: wantedImage(`${image}:${from}`),
    offer: one,
  };
};
const scene = (more: Partial<Scene> = {}): Scene => ({
  now,
  parts: [],
  machines: [machine('mini', 'amd64')],
  others: [],
  streams: 0,
  files: [],
  earlier: [],
  siblings: [],
  ...more,
});
const signals = (more: object) => ({ notes: { text: [], releases: 1, signals: { ...noSignals, ...more } } });
const tile = (result: ReturnType<typeof assess>, name: string) => result.checks.find((check) => check.name === name);

describe('checks', () => {
  test('a plain patch passes', () => {
    const result = assess(pending('acme/tool', '1.0.0', '1.0.1'), scene());
    expect(result).toMatchObject({ grade: 'ok', verdict: 'All checks passed', needs: ['restart'], undo: true });
    expect(tile(result, 'Compatibility')).toMatchObject({ value: 'Supported', note: 'amd64 and arm64' });
    expect(tile(result, 'Download size')).toMatchObject({ value: '50 MB' });
  });
  test('a repository that is not connected asks for that, and is no fault', () => {
    const result = assess(pending('acme/tool', '1.0.0', '1.0.1'), scene({ closed: 'git.example.com' }));
    expect(result).toMatchObject({ grade: 'look', verdict: 'Git is not connected', needs: ['git', 'restart'] });
    expect(tile(result, 'Change')).toMatchObject({ value: 'Git not connected', note: 'git.example.com' });
    const refused = assess(pending('acme/tool', '1.0.0', '1.0.1'), scene({ refusal: 'The file is locked' }));
    expect(refused).toMatchObject({ grade: 'stop', verdict: 'Cannot be changed from here' });
  });
  const databases: [image: string, from: string, to: string, grade: string, verdict: string][] = [
    ['postgres', '17', '18', 'stop', 'Data migration required'],
    ['postgres', '17.5', '17.6', 'ok', 'All checks passed'],
    ['pgvector/pgvector', '0.8.0-pg17', '0.8.1-pg17', 'ok', 'All checks passed'],
    ['mariadb', '11.4.2', '11.4.5', 'ok', 'All checks passed'],
    ['mariadb', '11.4', '11.8', 'look', 'Changes the database'],
    ['mysql', '8.4', '9.7', 'look', 'Changes the database'],
    ['mongo', '7.0', '8.0', 'look', 'Changes the database'],
    ['redis', '7.4', '8.0', 'look', 'Changes the database'],
    ['redis', '7.2', '7.4', 'ok', 'All checks passed'],
    ['elasticsearch', '8.19.0', '9.0.0', 'look', 'Changes the database'],
  ];
  test.each(databases)('%s %s to %s: %s', (image, from, to, grade, verdict) => {
    const result = assess(pending(image, from, to), scene());
    expect(result).toMatchObject({ grade, verdict, undo: grade === 'ok' });
    expect(tile(result, 'Rollback')!.value).toBe(grade === 'ok' ? 'Supported' : 'Not supported');
  });
  test('no build for the machine, with another machine that fits', () => {
    const one = pending('acme/tool', '1.0.0', '1.0.1');
    one.offer!.images[0]!.archs = ['amd64'];
    const result = assess(one, scene({ machines: [machine('pi', 'arm64')], others: [machine('mini', 'amd64')] }));
    expect(result).toMatchObject({
      grade: 'stop',
      verdict: 'No compatible build',
      needs: ['build', 'restart'],
      move: { machine: 'mini' },
    });
    expect(tile(result, 'Compatibility')).toMatchObject({ value: 'No arm64 image', note: 'Runs on pi' });
  });
  test('a chart that needs a newer Kubernetes', () => {
    const one = {
      ...pending('acme/tool', '1.12.0', '1.13.1', { images: [], chart: { version: '1.13.1', kube: '>=1.34.0-0' } }),
      type: 'chart' as const,
    };
    const platform = { id: 'k3s', version: 'v1.33.4+k3s1' } as unknown as Platform;
    expect(assess(one, scene({ platform }))).toMatchObject({ grade: 'stop', verdict: 'Newer Kubernetes required' });
    expect(tile(assess(one, scene({ platform })), 'Compatibility')).toMatchObject({
      value: 'Requires Kubernetes 1.34.0',
      note: '1.33.4 installed',
    });
  });
  test('settings that are in use', () => {
    const setup = { setup: { variables: [{ name: 'OLD_NAME', value: 'x' }, { name: 'OTHER' }] } };
    const settings = [{ name: 'OLD_NAME', text: 'OLD_NAME was removed', change: 'removed' as const }];
    const used = assess(pending('acme/tool', '1.0.0', '1.0.1', signals({ settings })), scene({ setup }));
    expect(used).toMatchObject({ grade: 'look', verdict: 'File changes required', needs: ['files', 'restart'] });
    expect(tile(used, 'Configuration')).toMatchObject({ value: '1 option to replace', note: 'OLD_NAME' });
    const lost = assess(pending('acme/tool', '1.0.0', '1.0.1', { lostEnv: ['OTHER', 'PATH'] }), scene({ setup }));
    expect(tile(lost, 'Configuration')).toMatchObject({ value: '1 option affected', note: 'OTHER' });
    const fine = assess(pending('acme/tool', '1.0.0', '1.0.1'), scene({ setup }));
    expect(tile(fine, 'Configuration')).toMatchObject({ value: 'No changes', note: '2 options checked', result: 'ok' });
  });
  test('a version that failed here before is blocked', () =>
    expect(
      assess(
        pending('acme/tool', '1.0.0', '1.0.1'),
        scene({
          earlier: [{ available: '1.0.1', state: 'rolledBack', downtime: 9, problem: '145 restarts', at: now }],
        }),
      ),
    ).toMatchObject({ grade: 'stop', verdict: 'Caused an outage' }));
  test('security does not ask for a review', () => {
    const result = assess(
      pending('acme/tool', '1.0.0', '1.0.1', signals({ fixes: ['CVE-2026-1'], severity: 'high' })),
      scene(),
    );
    expect(result).toMatchObject({ grade: 'ok', needs: ['security', 'restart'] });
    expect(tile(result, 'Security')).toMatchObject({ value: '1 fix', note: 'High severity' });
  });
  test('a major release without notes needs a review', () =>
    expect(assess(pending('acme/tool', '1.0.0', '2.0.0', { size: 'major', notes: null }), scene())).toMatchObject({
      grade: 'look',
      verdict: 'No release notes',
    }));
  test('not enough room for the download', () =>
    expect(
      assess(
        pending('acme/tool', '1.0.0', '1.0.1'),
        scene({ machines: [machine('pi', 'arm64', { diskUsed: 499.95e9 })] }),
      ),
    ).toMatchObject({
      grade: 'stop',
      verdict: 'Not enough free space',
    }));
  test('the newest small release comes first when the project asks for it', () => {
    const small = pending('nextcloud', '33.0.2', '33.0.12');
    const major = {
      ...pending('nextcloud', '33.0.2', '34.0.7', { lane: 'major', size: 'major', lastFirst: true }),
      id: 'app~major',
      lane: 'major' as const,
    };
    expect(assess(major, scene({ siblings: [small, major] }))).toMatchObject({
      grade: 'stop',
      after: 'app',
      verdict: 'Requires 33.0.12 first',
    });
    expect(assess(major, scene({ siblings: [major] })).after).toBeUndefined();
  });
  test('an image that is replaced, and a project that is only archived', () => {
    const found = (text: string) => ({
      print: '',
      installed: '',
      offers: [],
      tracking: 'version' as const,
      retired: { text },
    });
    const one = pending('acme/tool', '1.0.0', '1.0.1');
    expect(assess({ ...one, found: found('Deprecated') }, scene())).toMatchObject({
      grade: 'stop',
      verdict: 'Image no longer maintained',
      needs: ['retired', 'restart'],
    });
    expect(assess({ ...one, found: found('Archived') }, scene()).grade).toBe('look');
  });
  test('a plugin adds its own findings to an update', () => {
    const plugin = {
      checks: [{ name: 'Extensions', value: '2 of 11 disabled', note: 'Deck and Tables', result: 'look' }],
      needs: ['oneway'],
    } as unknown as Scene['plugin'];
    const result = assess(pending('acme/tool', '1.0.0', '1.0.1'), scene({ plugin }));
    expect(result).toMatchObject({ grade: 'look', undo: false });
    expect(tile(result, 'Extensions')).toMatchObject({ icon: 'sliders', note: 'Deck and Tables' });
  });
  test('labels are short and never talk to the reader', () => {
    const all = databases.flatMap(
      ([image, from, to]) => assess(pending(image, from, to), scene({ streams: 2 })).checks,
    );
    for (const { name, value, note } of all) {
      expect(name.split(' ').length).toBeLessThanOrEqual(3);
      for (const text of [name, value, note ?? '']) expect(text).not.toMatch(/\b(you|your|me|my)\b|—|,$/i);
    }
  });
});
