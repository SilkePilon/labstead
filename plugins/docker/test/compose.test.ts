import { describe, expect, test } from 'vitest';
import { readDotenv, setDotenv } from '../src/setup/dotenv.ts';
import { interpolate, soleName } from '../src/setup/interpolate.ts';
import { readRemote } from '../src/setup/repo.ts';
import { isSecret } from '../src/setup/secrets.ts';
import { mergeService } from '../src/setup/service.ts';
import { readDuration, writeSize } from '../src/setup/sizes.ts';

describe('variables in a Compose file', () => {
  const values = { NAME: 'web', EMPTY: '' };
  test.each([
    ['$NAME-1', 'web-1'],
    ['${NAME}', 'web'],
    ['${GONE:-a}-${GONE-b}', 'a-b'],
    ['${EMPTY:-a}-${EMPTY-b}', 'a-'],
    ['${GONE:-${NAME}}', 'web'],
    ['${NAME:+yes}${GONE:+no}', 'yes'],
    ['$$NAME costs 5$', '$NAME costs 5$'],
  ])('%s', (text, wanted) => expect(interpolate(text, values).text).toBe(wanted));
  test('missing ones are named', () =>
    expect(interpolate('${A}${B:?need it}${C:-x}', values).missing).toEqual(['A', 'B']));
  test('a value that is only a variable is known', () => {
    expect(soleName('${TAG:-1}')).toBe('TAG');
    expect(soleName('x:${TAG}')).toBeUndefined();
  });
});

describe('.env files', () => {
  const text = '# top\nexport A=1 # one\nB="two words"\nC=\'$x\'\r\nA=3\n';
  test('are read', () =>
    expect(readDotenv(text).map(({ name, value }) => [name, value])).toEqual([
      ['A', '1'],
      ['B', 'two words'],
      ['C', '$x'],
      ['A', '3'],
    ]));
  test('only change the line that counts', () => {
    expect(setDotenv(text, 'A', '4')).toBe(text.replace('A=3', 'A=4'));
    expect(setDotenv(text, 'B', "it's")).toBe(text.replace('"two words"', '"it\'s"'));
    expect(setDotenv(text, 'D', 'a b')).toBe(`${text}D='a b'\n`);
    expect(setDotenv(text, 'B', undefined)).toBe(text.replace('B="two words"\n', ''));
    expect(setDotenv('X=1 # keep', 'X', '2')).toBe('X=2 # keep');
  });
});

test('services are merged as Compose does', () => {
  expect(
    mergeService(
      { environment: ['A=1', 'B=2'], ports: ['1:1'], image: 'x', deploy: { resources: { limits: { memory: '1g' } } } },
      { environment: { B: 3 }, ports: ['2:2'], image: 'y', deploy: { replicas: 2 } },
    ),
  ).toEqual({
    environment: { A: '1', B: '3' },
    ports: ['1:1', '2:2'],
    image: 'y',
    deploy: { resources: { limits: { memory: '1g' } }, replicas: 2 },
  });
});

test('secrets are recognised, settings are not', () => {
  for (const [name, value] of [
    ['DB_PASSWORD', 'x1'],
    ['API_KEY', 'abc'],
    ['JWT_SECRET', 'abc'],
    ['CLOUDFLARE_TOKEN', 'abc'],
    ['DATABASE_URL', 'postgres://u:p@db/x'],
  ] as const)
    expect(isSecret(name, value), name).toBe(true);
  for (const [name, value] of [
    ['TZ', 'Europe/Amsterdam'],
    ['PASSWORD_FILE', '/run/x'],
    ['DISABLE_PASSWORD', 'true'],
    ['KEYBOARD', 'us'],
    ['TOKEN_URL', 'http://x'],
    ['PUID', '1000'],
  ] as const)
    expect(isSecret(name, value), name).toBe(false);
});

test('sizes and times', () => {
  expect([2 ** 30, 1.5 * 2 ** 30, 1000].map(writeSize)).toEqual(['1g', '1536m', '1000']);
  expect([readDuration('1m30s'), readDuration('500ms'), readDuration('soon')]).toEqual([90_000, 500, undefined]);
});

test('repositories are found from every form of address', () => {
  const remote = (url: string) =>
    readRemote(`[core]\n\tbare = false\n[remote "origin"]\n\turl = ${url}\n\tfetch = +refs/heads/*`);
  expect(remote('git@git.example.com:alex/home.git')).toBe('ssh://git@git.example.com/alex/home');
  expect(remote('ssh://git@git.example.com:2222/alex/home')).toBe('ssh://git@git.example.com:2222/alex/home');
  for (const url of ['https://git.example.com/alex/home.git', 'https://alex:token@git.example.com/alex/home'])
    expect(remote(url), url).toBe('https://git.example.com/alex/home');
  expect(readRemote('[core]')).toBeUndefined();
});
