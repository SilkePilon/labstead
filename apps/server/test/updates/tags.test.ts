import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseRef, sourceOf, writeRef } from '../../src/updates/registry/ref.ts';
import { type Candidate, type PickInput, pick } from '../../src/updates/versions/pick.ts';
import { parseTag } from '../../src/updates/versions/tag.ts';
import { tagCases } from './tags.cases.ts';

const recorded: Record<string, string[]> = JSON.parse(
  readFileSync(new URL('./fixtures/tags.json', import.meta.url), 'utf8'),
);
const text = (found?: Candidate) => (found ? `${found.tag} ${found.size}` : '');
const first = (input: PickInput) => {
  const { small, major } = pick({ year: 2027, ...input });
  return [text(small[0]), text(major[0])];
};

describe('recorded tags of popular images', () => {
  test('covers at least 100 images', () => expect(tagCases.length).toBeGreaterThan(100));
  test.each(tagCases)('%s', (image, ...expected) => {
    const ref = parseRef(image)!;
    if (expected.length === 1) return expect(parseTag(ref.tag!).kind).toBe(expected[0]);
    expect(first({ tag: ref.tag!, tags: recorded[sourceOf(ref)]! })).toEqual(expected);
  });
});

describe('rules for versions', () => {
  const rows: [what: string, input: PickInput, small: string, major: string][] = [
    [
      'keeps the build number of LinuxServer',
      { tag: '4.0.15-ls280', tags: ['4.0.15-ls281', '4.0.16-ls279', '4.0.17'] },
      '4.0.16-ls279 patch',
      '',
    ],
    [
      'sees a new build of the same version',
      { tag: '4.0.15-ls280', tags: ['4.0.15-ls281', '4.0.14-ls290'] },
      '4.0.15-ls281 build',
      '',
    ],
    [
      'leaves out pre-releases',
      { tag: '1.2.3', tags: ['1.3.0-rc.1', '1.3.0-beta2', '1.3.0b1', '1.3.0.dev20260101', '1.2.4'] },
      '1.2.4 patch',
      '',
    ],
    [
      'takes pre-releases when wanted',
      { tag: '1.2.3', tags: ['1.3.0-rc.1', '1.3.0-beta2', '1.2.4'], pre: true },
      '1.3.0-rc.1 minor',
      '',
    ],
    [
      'moves from a beta to the release',
      { tag: '2.0.0-beta.1', tags: ['2.0.0-beta.3', '2.0.0', '2.0.0-beta.0'] },
      '2.0.0 patch',
      '',
    ],
    [
      'stays on the beta line until the release',
      { tag: '2.0.0-beta.1', tags: ['2.0.0-beta.3', '2.1.0-beta.1'] },
      '2.0.0-beta.3 patch',
      '',
    ],
    ['never goes back', { tag: '3.2.0', tags: ['3.1.9', '2.9.9', '3.2.0'] }, '', ''],
    [
      'keeps the precision of a floating tag',
      { tag: '17', tags: ['17', '17.6', '18', '18.1', '18.1.2', '19beta1'] },
      '',
      '18 major',
    ],
    [
      'keeps the processor in the tag',
      { tag: 'arm64v8-1.2.0', tags: ['amd64-1.3.0', 'arm64v8-1.2.1', '1.4.0'] },
      'arm64v8-1.2.1 patch',
      '',
    ],
    [
      'keeps the major version of Postgres in an extension image',
      { tag: 'pg17-v0.8.0', tags: ['pg18-v0.9.0', 'pg17-v0.8.1'] },
      'pg17-v0.8.1 patch',
      '',
    ],
    [
      'keeps the PHP version',
      { tag: '6.8.2-php8.3-apache', tags: ['6.8.3-php8.4-apache', '6.8.3-php8.3-apache', '6.9.0-php8.3-fpm'] },
      '6.8.3-php8.3-apache patch',
      '',
    ],
    [
      'prefers the same Alpine version',
      { tag: '22.12.0-alpine3.20', tags: ['22.13.0-alpine3.20', '22.13.0-alpine3.21'] },
      '22.13.0-alpine3.20 minor',
      '',
    ],
    [
      'follows a newer Alpine when the old one is gone',
      { tag: '22.12.0-alpine3.20', tags: ['22.12.0-alpine3.21', '22.14.0-alpine3.22'] },
      '22.14.0-alpine3.22 minor',
      '',
    ],
    [
      'does not change the Debian release',
      { tag: '17.2-bookworm', tags: ['17.6-trixie', '17.5-bookworm'] },
      '17.5-bookworm minor',
      '',
    ],
    [
      'reads MinIO dates',
      {
        tag: 'RELEASE.2025-04-22T22-12-26Z',
        tags: ['RELEASE.2025-09-07T16-13-09Z', 'RELEASE.2025-10-01T00-00-00Z.hotfix.abc1234', 'latest'],
      },
      'RELEASE.2025-09-07T16-13-09Z minor',
      '',
    ],
    ['reads plain dates', { tag: '20250101', tags: ['20250301', '20241201', '1.5.0'] }, '20250301 minor', ''],
    ['a new year is no major release', { tag: '2026.12.4', tags: ['2027.1.0', '2027.1.0b3'] }, '2027.1.0 minor', ''],
    ['pins the major version', { tag: '1.5.0', tags: ['1.6.0', '2.0.0'], pin: true }, '1.6.0 minor', ''],
    ['offers both lanes', { tag: '1.5.0', tags: ['1.6.0', '2.0.0', '3.1.0'] }, '1.6.0 minor', '3.1.0 major'],
    [
      'one major version at a time',
      { tag: '31.0.2-apache', tags: ['32.0.1-apache', '32.0.6-apache', '33.0.0-apache'], steps: 'major' },
      '',
      '32.0.6-apache major',
    ],
    [
      'one minor version at a time',
      { tag: '1.11.2', tags: ['1.11.3', '1.12.0', '1.12.4', '1.13.1'], steps: 'minor' },
      '1.12.4 minor',
      '',
    ],
    [
      'accepts an extra number when nothing floats',
      { tag: 'v2.4', tags: ['v2.4', 'v2.5.1', 'v2.5'] },
      'v2.5.1 minor',
      '',
    ],
    ['ignores dated nightly builds', { tag: '0.21.1', tags: ['20261230.0.1529', '0.22.0'] }, '0.22.0 minor', ''],
    [
      'ignores builds of branches',
      { tag: '1.2.3', tags: ['1.3.0-nightly', '1.3.0-develop', 'pr-900', '1.3.0-amd64', '1.3.0-feature-x'] },
      '',
      '',
    ],
    [
      'follows a commit suffix',
      { tag: '2024.5.13-a0bc346', tags: ['2024.10.22-7ca5933'] },
      '2024.10.22-7ca5933 minor',
      '',
    ],
  ];
  test.each(rows)('%s', (_, input, small, major) => expect(first(input)).toEqual([small, major]));
  test.each(['latest', 'stable', 'pg17', 'java21', 'lts-alpine', '2022-latest', 'master-omnibus', 'latest-pg16'])(
    '%s moves',
    (tag) => expect(parseTag(tag).kind).toBe('moving'),
  );
  test.each(['sha-1a2b3c4', 'b41c7e0', 'main-7ca5933'])('%s is a commit', (tag) =>
    expect(parseTag(tag).kind).toBe('commit'),
  );
});

describe('image names', () => {
  const rows: [string, string, string | undefined, string | undefined][] = [
    ['nginx', 'docker.io/library/nginx', undefined, undefined],
    ['docker.io/library/nginx:1.27', 'docker.io/library/nginx', '1.27', undefined],
    ['index.docker.io/grafana/grafana:12.0.0', 'docker.io/grafana/grafana', '12.0.0', undefined],
    ['localhost:5000/app', 'localhost:5000/app', undefined, undefined],
    ['registry.home.example:5000/team/app:v1@sha256:ab', 'registry.home.example:5000/team/app', 'v1', 'sha256:ab'],
    ['docker-pullable://ghcr.io/a/b@sha256:cd', 'ghcr.io/a/b', undefined, 'sha256:cd'],
  ];
  test.each(rows)('%s', (image, key, tag, digest) => {
    const ref = parseRef(image)!;
    expect([`${ref.host}/${ref.path}`, ref.tag, ref.digest]).toEqual([key, tag, digest]);
  });
  test('an image id has no name', () => expect(parseRef('sha256:0123')).toBeUndefined());
  test('writes the short name', () => expect(writeRef(parseRef('docker.io/library/redis:8')!)).toBe('redis:8'));
});
