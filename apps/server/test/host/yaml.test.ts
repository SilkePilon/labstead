import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { YamlEdit } from '@labstead/sdk';
import { describe, expect, test } from 'vitest';
import { isMap, isScalar, isSeq, type Node, parseAllDocuments } from 'yaml';
import { editYaml } from '../../src/host/yaml/edit.ts';
import { parseYaml } from '../../src/host/yaml/index.ts';

const fixture = (name: string) => readFileSync(join(import.meta.dirname, 'fixtures', name), 'utf8');
const compose = fixture('compose.yaml');
const manifests = fixture('manifests.yaml');

function changes(before: string, edits: YamlEdit[]): string[] {
  const old = before.split('\n');
  const fresh = editYaml(before, edits).split('\n');
  let head = 0;
  while (head < old.length && old[head] === fresh[head]) head++;
  let tail = 0;
  while (tail < Math.min(old.length, fresh.length) - head && old.at(-1 - tail) === fresh.at(-1 - tail)) tail++;
  return [
    ...old.slice(head, old.length - tail).map((line) => `-${line}`),
    ...fresh.slice(head, fresh.length - tail).map((line) => `+${line}`),
  ];
}
const set = (path: YamlEdit['path'], value: YamlEdit['value']): YamlEdit[] => [{ path, value }];
const remove = (...path: YamlEdit['path']): YamlEdit[] => [{ path, remove: true }];

describe('values', () => {
  test('keeps quotes and the comment behind a value', () => {
    expect(changes(compose, set(['services', 'jellyfin', 'image'], 'jellyfin/jellyfin:10.11.0'))).toEqual([
      '-    image: "jellyfin/jellyfin:10.10.3"   # pinned on purpose',
      '+    image: "jellyfin/jellyfin:10.11.0"   # pinned on purpose',
    ]);
    expect(changes(compose, set(['services', 'sonarr', 'environment', 'UMASK'], '002'))).toEqual([
      "-      UMASK: '022'",
      "+      UMASK: '002'",
    ]);
    expect(changes(compose, set(['services', 'jellyfin', 'deploy', 'resources', 'limits', 'memory'], '4g'))).toEqual([
      '-          memory: 2g',
      '+          memory: 4g',
    ]);
    expect(editYaml(compose, set(['name'], 'media'))).toBe(compose);
  });

  test('quotes what other readers would misread', () => {
    expect(editYaml('a: b\n', set(['a'], 'yes'))).toBe('a: "yes"\n');
    expect(editYaml('a: b\n', set(['a'], '22:22'))).toBe('a: "22:22"\n');
    expect(editYaml('a: b\n', set(['a'], '1.10'))).toBe('a: "1.10"\n');
    expect(editYaml("a: b\nc: 'd'\n", set(['a'], '* * *'))).toBe("a: '* * *'\nc: 'd'\n");
    expect(editYaml('a: b\n', set(['a'], null))).toBe('a: null\n');
    expect(editYaml('a: b\n', set(['a'], 5))).toBe('a: 5\n');
  });

  test('selects entries of lists by number, value and match', () => {
    expect(changes(compose, set(['services', 'jellyfin', 'ports', 0], '8097:8096'))).toEqual([
      '-      - "8096:8096"   # web',
      '+      - "8097:8096"   # web',
    ]);
    const image: YamlEdit['path'] = [
      { kind: 'Deployment', 'metadata.name': 'web' },
      'spec',
      'template',
      'spec',
      'containers',
      { name: 'web' },
      'image',
    ];
    expect(changes(manifests, set(image, 'ghcr.io/example/web:1.3.0'))).toEqual([
      '-        image: ghcr.io/example/web:1.2.3 # {"$imagepolicy": "flux-system:web"}',
      '+        image: ghcr.io/example/web:1.3.0 # {"$imagepolicy": "flux-system:web"}',
    ]);
    const env = [0, 'spec', 'template', 'spec', 'containers', { name: 'web' }, 'env'];
    expect(changes(manifests, set([...env, { name: 'LEVEL' }, 'value'], 'debug'))).toEqual([
      '-        - {name: LEVEL, value: info}',
      '+        - {name: LEVEL, value: debug}',
    ]);
  });

  test('keeps blocks of text', () => {
    expect(changes(manifests, set([2, 'data', 'app.conf'], 'a = 2\n\nb = 2\n'))).toEqual(['-    a = 1', '+    a = 2']);
    expect(editYaml('a: |\n  x\nb: 1\n', set(['a'], 'word'))).toBe('a: word\nb: 1\n');
  });

  test('keeps anchors and tags apart', () => {
    expect(editYaml('a: &x 1 # one\nb: *x\n', set(['a'], 2))).toBe('a: &x 2 # one\nb: *x\n');
    expect(editYaml('a: &x 1\nb: *x # two\n', set(['b'], 2))).toBe('a: &x 1\nb: 2 # two\n');
    expect(editYaml('a: !secret name # one\n', set(['a'], 'b'))).toBe('a: b # one\n');
  });
});

describe('keys and entries', () => {
  test('adds a key, also where nothing is yet', () => {
    expect(changes(compose, set(['services', 'jellyfin', 'deploy', 'resources', 'limits', 'cpus'], '2.0'))).toEqual([
      '+          cpus: "2.0"',
    ]);
    expect(changes(compose, set(['services', 'qbittorrent', 'deploy', 'resources', 'limits', 'memory'], '1g'))).toEqual(
      ['+    deploy:', '+      resources:', '+        limits:', '+          memory: 1g'],
    );
    const limits = [0, 'spec', 'template', 'spec', 'containers', { name: 'web' }, 'resources', 'limits', 'memory'];
    expect(changes(manifests, set(limits, '512Mi'))).toEqual([
      '-        resources: {}',
      '+        resources:',
      '+          limits:',
      '+            memory: 512Mi',
    ]);
    expect(changes(compose, set(['networks', 'default', 'external'], true))).toEqual(['+    external: true']);
    expect(changes(manifests, set([0, 'metadata', 'labels', 'tier'], 'front'))).toEqual([
      '-  labels: {app: web}',
      '+  labels: {app: web, tier: front}',
    ]);
  });

  test('adds entries in the style of the file', () => {
    expect(changes(compose, set(['services', 'jellyfin', 'volumes', 2], './cache:/cache'))).toEqual([
      '+      - ./cache:/cache',
    ]);
    expect(changes(compose, set(['services', 'sonarr', 'command', 2], '--three'))).toEqual([
      '-    command: ["--one", "--two"]',
      '+    command: ["--one", "--two", "--three"]',
    ]);
    const env = [0, 'spec', 'template', 'spec', 'containers', { name: 'web' }, 'env', { name: 'NEW' }];
    expect(changes(manifests, set([...env, 'value'], 'yes'))).toEqual([
      '+        - name: NEW',
      '+          value: "yes"',
    ]);
    const helper = [0, 'spec', 'template', 'spec', 'containers', { name: 'helper' }, 'env', { name: 'A' }, 'value'];
    expect(changes(manifests, set(helper, '1'))).toEqual([
      '+        env:',
      '+        - name: A',
      '+          value: "1"',
    ]);
  });

  test('removes keys and entries and leaves the comments of others', () => {
    expect(changes(compose, remove('services', 'jellyfin', 'ports', 0))).toEqual(['-      - "8096:8096"   # web']);
    expect(changes(compose, remove('services', 'qbittorrent', 'environment', 'TZ'))).toEqual(['-      - TZ']);
    expect(changes(compose, remove('services', 'qbittorrent', 'healthcheck', 'interval'))).toEqual([
      '-      interval: 30s',
    ]);
    expect(changes(compose, remove('services', 'sonarr', 'labels', 'traefik.enable'))).toHaveLength(2);
    expect(changes(compose, remove('services', 'nothing', 'at', 'all'))).toEqual([]);
    const container = [0, 'spec', 'template', 'spec', 'containers', { name: 'web' }];
    expect(changes(manifests, remove(...container, 'name'))).toEqual([
      '-      - name: web',
      '-        image: ghcr.io/example/web:1.2.3 # {"$imagepolicy": "flux-system:web"}',
      '+      - image: ghcr.io/example/web:1.2.3 # {"$imagepolicy": "flux-system:web"}',
    ]);
    expect(editYaml('a:\n  b: 1\nc: 2\n', remove('a', 'b'))).toBe('a: {}\nc: 2\n');
    expect(editYaml('a:\n  - b # x\nc: 2\n', remove('a', 0))).toBe('a: []\nc: 2\n');
    const without = editYaml(compose, remove('services', 'sonarr'));
    expect(without).toContain('memory: 2g\n\n\n  # Downloads\n');
    expect(without).toContain('# the end');
  });

  test('changes only what differs in a whole list or map', () => {
    const volumes = ['./config:/config', './extra:/extra', '/mnt/media:/media:ro'];
    expect(changes(compose, set(['services', 'jellyfin', 'volumes'], volumes))).toEqual(['+      - ./extra:/extra']);
    expect(
      changes(compose, set(['services', 'jellyfin', 'deploy'], { resources: { limits: { memory: '2g', cpus: 1 } } })),
    ).toEqual(['+          cpus: 1']);
  });

  test('copies a shared part when one value in it changes', () => {
    const next = editYaml(compose, set(['services', 'jellyfin', 'environment', 'TZ'], 'UTC'));
    expect(changes(compose, set(['services', 'jellyfin', 'environment', 'TZ'], 'UTC'))).toEqual([
      '+    environment:',
      '+      TZ: UTC',
      '+      PUID: 1000',
    ]);
    const parsed = parseAllDocuments(next, { merge: true })[0]!.toJS();
    expect(parsed.services.sonarr.environment).toEqual({ TZ: 'Europe/Amsterdam', PUID: 1000, UMASK: '022' });
    expect(() => editYaml(compose, remove('services', 'jellyfin', 'restart'))).toThrow('shared part');
    expect(editYaml('a: &x\n  b: 1\nc: *x\n', set(['c', 'b'], 2))).toBe('a: &x\n  b: 1\nc:\n  b: 2\n');
  });
});

describe('files', () => {
  test('empty files, files without a last line end, and Windows line ends', () => {
    expect(editYaml('', set(['a', 'b'], 1))).toBe('a:\n  b: 1\n');
    expect(editYaml('# only this\n', set(['a'], 1))).toBe('# only this\na: 1\n');
    expect(editYaml('a: 1', set(['b'], 2))).toBe('a: 1\nb: 2');
    expect(editYaml('a: 1\nb: 2', remove('b'))).toBe('a: 1');
    expect(editYaml('a: 1 # x\r\nb: 2\r\n', set(['c'], 3))).toBe('a: 1 # x\r\nb: 2\r\nc: 3\r\n');
    expect(() => editYaml('a: {{ .Values.x }}\n  b', set(['a'], 1))).toThrow(/mistake/);
    expect(() => editYaml(manifests, set([{ kind: 'Ingress' }, 'a'], 1))).toThrow('3 parts');
  });

  test('parses one and several documents', async () => {
    expect(await parseYaml('a: 1')).toEqual({ a: 1 });
    expect(await parseYaml('a: 1', { all: true })).toEqual([{ a: 1 }]);
    expect(await parseYaml(manifests)).toHaveLength(3);
    await expect(parseYaml('a: [')).rejects.toMatchObject({ code: 'input' });
  });

  const lab = join(import.meta.dirname, '../../../../lab');
  const files = [
    ...readdirSync(lab, { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.ya?ml$/.test(name) && !name.includes('node_modules'))
      .map((name) => join(lab, name)),
    join(import.meta.dirname, 'fixtures/compose.yaml'),
    join(import.meta.dirname, 'fixtures/manifests.yaml'),
  ];
  const comments = (text: string) => text.split('\n').filter((line) => /^\s*#/.test(line)).length;

  test(`every value of ${files.length} real files can be changed, removed and added next to`, () => {
    let count = 0;
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      const documents = parseAllDocuments(text, { merge: true });
      if (documents.some(({ errors }) => errors.length > 0)) continue;
      const lines = text.split('\n').length;
      const visit = (node: Node | null, path: YamlEdit['path']) => {
        if (isMap(node)) {
          for (const pair of node.items) {
            const key = String((pair.key as { value: unknown }).value);
            if (!key.includes('<<')) visit(pair.value as Node | null, [...path, key]);
          }
          const added = editYaml(text, set([...path, 'zz-new'], { a: ['b'] }));
          expect(added.split('\n').length - lines, `${file} ${path.join('.')}`).toBeLessThanOrEqual(4);
          expect(comments(added)).toBe(comments(text));
          count++;
        } else if (isSeq(node)) {
          for (const [index, item] of node.items.entries()) visit(item as Node, [...path, index]);
          expect(comments(editYaml(text, set([...path, node.items.length], 'zz')))).toBe(comments(text));
          count++;
        } else if (isScalar(node) && path.length > 1) {
          const changed = editYaml(text, set(path, 'zz-changed'));
          expect(changed).toContain('zz-changed');
          expect(comments(changed)).toBe(comments(text));
          count++;
        }
        if (path.length > 1) {
          try {
            editYaml(text, remove(...path));
          } catch (error) {
            expect(`${error}`, `${file} ${path.join('.')}`).toMatch(/Unresolved alias|mistake|cannot be changed/);
            expect(text).toContain('&');
          }
        }
      };
      for (const [number, { contents }] of documents.entries()) {
        visit(contents as Node | null, documents.length > 1 || isMap(contents) ? [number] : []);
      }
    }
    expect(count).toBeGreaterThan(300);
  }, 50_000);
});
