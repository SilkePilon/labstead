import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkApp, checkStore, type KnownImage } from '../../src/store/check.ts';
import { readApp, readParts, readStore } from '../../src/store/read.ts';

const folder = resolve(import.meta.dirname, '../../../../store');
const text = (name: string) => readFileSync(join(folder, name), 'utf8');
const images = JSON.parse(text('images.json')) as Record<string, KnownImage>;
const logos = new Set(JSON.parse(text('logos.json')) as string[]);
const parts = readParts(text('parts.yaml'));

describe('the files of the store', () => {
  it('are all readable and correct', () => {
    const faults: string[] = [];
    const apps = readStore(folder, (error) => faults.push(error.message));
    faults.push(...checkStore(apps, images, (slug) => logos.has(slug)));
    expect(faults).toEqual([]);
    expect(apps.length).toBe(readdirSync(folder).filter((name) => name.endsWith('.yaml')).length - 1);
    expect(apps.length).toBeGreaterThanOrEqual(80);
  });
  it('hold no backup tools and no em dashes', () => {
    for (const name of readdirSync(folder).filter((one) => one.endsWith('.yaml')))
      expect(text(name), name).not.toMatch(/\u2014|\bback-?ups?\b/i);
  });
});

describe('the check of an app', () => {
  const good = `
name: Shop
what: A shop for testing
group: Other
link: https://shop.example.com
docs: [https://shop.example.com/docs]
memory: 64 MB
processors: [amd64]
services:
  app:
    image: ghcr.io/example/shop:1.2.3
    web: 80
    variables: { API_TOKEN: "{secret.token}" }
secrets: { token: {} }
`;
  const faultsOf = (change: (yaml: string) => string, known: string[] = ['amd64']) => {
    const app = readApp('shop.yaml', change(good), parts);
    const all = { [app.services.app!.image!]: { processors: known } };
    return checkApp(app, all, (slug) => slug === 'shop', new Set());
  };
  it('accepts a good file', () => expect(faultsOf((yaml) => yaml)).toEqual([]));
  it.each<[string, (yaml: string) => string, RegExp]>([
    ['a loose version', (yaml) => yaml.replace('1.2.3', 'latest'), /no exact version/],
    ['a fixed password', (yaml) => yaml.replace('"{secret.token}"', 'hunter22'), /API_TOKEN has a fixed value/],
    ['an unknown logo', (yaml) => `${yaml}logo: nothing\n`, /no logo nothing/],
    ['a port twice', (yaml) => yaml.replace('web: 80', 'web: 80\n    inner: [80]'), /lists port 80 twice/],
    ['a missing service', (yaml) => yaml.replace('web: 80', 'web: 80\n    needs: [database]'), /does not exist/],
    ['a word nobody knows', (yaml) => yaml.replace('{secret.token}', '{moon}'), /\{moon\} is not known/],
    [
      'a folder without a description',
      (yaml) => yaml.replace('web: 80', 'web: 80\n    folders: { films: /films }'),
      /films is not described/,
    ],
    ['a wish nobody fills', (yaml) => `${yaml}wants: { moon: { what: It needs a moon } }\n`, /no app offers moon/],
  ])('finds %s', (_, change, fault) => expect(faultsOf(change).join('\n')).toMatch(fault));
  it('finds a processor without an image', () =>
    expect(faultsOf((yaml) => yaml.replace('[amd64]', '[amd64, arm64]'))).toEqual([
      'shop: ghcr.io/example/shop:1.2.3 does not exist for arm64',
    ]));
  it('says where a file is wrong', () =>
    expect(() => readApp('shop.yaml', good.replace('group: Other', 'group: Stuff'), parts)).toThrow(
      /^shop\.yaml: group/,
    ));
});
