import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseRepo, readFeed } from '../../src/updates/notes/hosts.ts';
import { htmlToMarkdown } from '../../src/updates/notes/html.ts';
import { between, readRelease } from '../../src/updates/notes/match.ts';
import { cut, parseNotes, shorten } from '../../src/updates/notes/parse.ts';
import { readSignals } from '../../src/updates/notes/signals.ts';

interface Recorded {
  tag: string;
  preview: boolean;
  body: string;
}
const recorded: Record<string, Recorded[]> = JSON.parse(
  readFileSync(new URL('./fixtures/notes.json', import.meta.url), 'utf8'),
);
const read = (repo: string, from: number[], to: number[]) => {
  const releases = between(recorded[repo]!, from, to, repo.split('/')[1]!.toLowerCase());
  const lines = releases.flatMap(({ body }) => parseNotes(body));
  const signals = readSignals(
    lines,
    releases.map(({ body }) => body),
  );
  return {
    tags: releases.map(({ tag }) => tag),
    text: shorten(lines),
    signals,
    names: signals.settings.map(({ name }) => name),
  };
};

describe('recorded release notes', () => {
  test('Vaultwarden: advisories, severity and a changed setting', () => {
    const { tags, signals, names, text } = read('dani-garcia/vaultwarden', [1, 37, 4], [1, 38, 0]);
    expect(tags).toEqual(['1.38.0', '1.37.5']);
    expect(signals.fixes).toHaveLength(4);
    expect(signals.severity).toBe('medium');
    expect(signals.breaking).toEqual([]);
    expect(names).toContain('ENFORCE_SINGLE_ORG_WITH_RESET_PW_POLICY');
    expect(text[0]).toMatch(/^Security: /);
  });
  test('Traefik: three advisories in a list without a heading', () => {
    const { signals, text } = read('traefik/traefik', [3, 8, 2], [3, 8, 3]);
    expect(signals.fixes).toContain('GHSA-7VPC-68C2-VJW4');
    expect(text.some((line) => /bump/i.test(line))).toBe(false);
    expect(text.some((line) => /migration guide/i.test(line))).toBe(false);
  });
  test('Immich: breaking changes of a major release', () => {
    expect(read('immich-app/immich', [3, 4, 3], [4, 0, 1]).signals.breaking).toContain('Raise vchord minimum');
  });
  test('Grafana: one breaking change and its security fixes', () => {
    const { signals } = read('grafana/grafana', [13, 3, 4], [13, 4, 1]);
    expect(signals.breaking).toHaveLength(1);
    expect(signals.fixes.every((id) => id.startsWith('CVE-'))).toBe(true);
  });
  test('Paperless: names of settings survive escaping', () => {
    const { text, signals } = read('paperless-ngx/paperless-ngx', [3, 5, 9], [3, 6, 3]);
    expect(text.join('\n')).toContain('PAPERLESS_COOKIE_SECURE');
    expect(signals.breaking).toEqual([]);
  });
  test('Home Assistant: fixes without people, numbers and links', () => {
    const { text } = read('home-assistant/core', [2026, 12, 3], [2026, 12, 4]);
    expect(text).toContain('Fix event loop blocking in Open Router');
    expect(text.join('\n')).not.toMatch(/@|#\d|\( ?-|docs\]/);
  });
  test('n8n: tags with the name of the package, without pre-releases', () =>
    expect(read('n8n-io/n8n', [3, 7, 7], [3, 7, 9]).tags).toEqual(['n8n@3.7.9', 'n8n@3.7.8']));
  test('AdGuard Home: sections below "Full changelog" count', () =>
    expect(read('AdguardTeam/AdGuardHome', [0, 107, 79], [0, 107, 80]).text.length).toBeGreaterThan(0));
  test('Gluetun: release candidates are left out', () =>
    expect(read('qdm12/gluetun', [3, 41, 3], [3, 41, 4]).tags).toEqual(['v3.41.4']));
  test.each(Object.keys(recorded))('%s: short clean lines', (repo) => {
    for (const { body } of recorded[repo]!)
      for (const line of shorten(parseNotes(body))) {
        expect(line.length).toBeLessThanOrEqual(170);
        expect(line).not.toMatch(/https?:\/\/|\]\(|^\W*$|\*\*/);
      }
  });
});

describe('rules for notes', () => {
  const signals = (body: string) => readSignals(parseNotes(body), [body]);
  test.each([
    ['## Breaking changes\n- The old API is gone', 1],
    ['### ⚠️ BREAKING CHANGES\n\n* **core:** drop Node 18', 1],
    ['- feat(api)!: remove v1', 1],
    ['- **BREAKING:** new config file', 1],
    ['## Breaking changes\nNone', 0],
    ['## Breaking changes\n- No breaking changes in this release', 0],
    ['- Fix breaking the layout on phones', 0],
    ['- Avoid breaking long words', 0],
  ])('breaking changes in %j: %i', (body, count) => expect(signals(body).breaking).toHaveLength(count));
  test.each([
    ['Fixes CVE-2026-1234 and CVE-2026-1235', 2],
    ['- Fix a path traversal in the upload', 1],
    ['## Security\n- Fixes an XSS in the editor', 1],
    ['- Add a security policy to the docs', 0],
    ['- New option for the vulnerability scanner', 0],
  ])('security fixes in %j: %i', (body, count) => expect(signals(body).fixes).toHaveLength(count));
  test.each([
    ['You cannot downgrade after this update.', true],
    ['Downgrading is not supported.', true],
    ['This migration is irreversible.', true],
    ['It is a one-way migration.', true],
    ['You can roll back at any time.', false],
    ['The downgrade button was moved.', false],
  ])('%j means no way back: %s', (body, oneway) => expect(signals(body).oneway !== undefined).toBe(oneway));
  test('tells what happened to a setting', () =>
    expect(
      signals(
        '## Breaking changes\n- `OLD_NAME` was removed\n- `A_NAME` was renamed to `B_NAME`\n- `LIMIT_SIZE` now defaults to 5',
      ).settings.map(({ name, change }) => `${name} ${change}`),
    ).toEqual(['OLD_NAME removed', 'A_NAME renamed', 'B_NAME renamed', 'LIMIT_SIZE changed']));
  test('cuts at a word', () => expect(cut('word '.repeat(60)).length).toBeLessThanOrEqual(151));
});

describe('finding the right releases', () => {
  const tags = (...list: string[]) => list.map((tag) => ({ tag, preview: /rc|beta/.test(tag), body: '' }));
  test.each([
    ['v1.2.3', '', [1, 2, 3]],
    ['server-v1.2.3', 'server-', [1, 2, 3]],
    ['n8n@3.8.5', 'n8n@', [3, 8, 5]],
    ['release-1.31.11', 'release-', [1, 31, 11]],
    ['version/2026.11.1', 'version/', [2026, 11, 1]],
    ['RELEASE.2025-09-07T16-13-09Z', '', [2025, 9, 7, 16, 13, 9]],
  ])('%s', (tag, prefix, numbers) => {
    const found = readRelease(tag)!;
    expect([found.prefix, found.version.numbers]).toEqual([prefix, numbers]);
  });
  test('keeps to one component of a repository', () =>
    expect(
      between(
        tags('helm-loki-7.8.0', 'v3.6.1', 'v3.6.0', 'helm-loki-3.6.1', 'v3.5.0'),
        [3, 5, 0],
        [3, 6, 1],
        'loki',
      ).map(({ tag }) => tag),
    ).toEqual(['v3.6.1', 'v3.6.0']));
  test('reads a floating version', () =>
    expect(
      between(tags('v35.0.4', 'v34.0.7', 'v34.0.1', 'v33.0.1'), [33], [34], 'server').map(({ tag }) => tag),
    ).toEqual(['v34.0.7', 'v34.0.1']));
});

describe('sources', () => {
  test.each([
    ['https://github.com/acme/tool.git', 'github', 'acme/tool'],
    ['git@github.com:acme/tool.git', 'github', 'acme/tool'],
    ['https://github.com/acme/tool/tree/main/docker', 'github', 'acme/tool'],
    ['https://gitlab.com/group/sub/tool/-/releases', 'gitlab', 'group/sub/tool'],
    ['https://codeberg.org/forgejo/forgejo', 'forgejo', 'forgejo/forgejo'],
  ])('%s', (link, type, path) => expect(parseRepo(link)).toMatchObject({ type, path }));
  test('other sites are no repository', () => expect(parseRepo('https://example.com/a/b')).toBeUndefined());
  test('reads the feed of GitHub when the limit is reached', () => {
    const feed = `<feed><entry><updated>2026-12-20T10:00:00Z</updated><link rel="alternate" href="https://github.com/acme/tool/releases/tag/v1.1.0"/><content type="html">&lt;h2&gt;Fixes&lt;/h2&gt;&lt;ul&gt;&lt;li&gt;Faster &amp;amp; smaller&lt;/li&gt;&lt;/ul&gt;</content></entry></feed>`;
    expect(readFeed(feed)).toEqual([
      {
        tag: 'v1.1.0',
        at: Date.UTC(2026, 11, 20, 10),
        preview: false,
        link: 'https://github.com/acme/tool/releases/tag/v1.1.0',
        body: '## Fixes\n\n- Faster & smaller',
      },
    ]);
  });
  test('reads a page without scripts and menus', () =>
    expect(
      htmlToMarkdown(
        '<nav>Menu</nav><main><script>x()</script><h2 id="a">Backward-incompatible changes</h2><details><summary>Tado</summary><p>Gone.</p></details></main>',
      ),
    ).toBe('## Backward-incompatible changes\n\n- **Tado** Gone.'));
});
