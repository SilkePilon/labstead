import { readFileSync } from 'node:fs';
import { DAY, HOUR, MINUTE } from '../../src/updates/clock.ts';
import { htmlToMarkdown } from '../../src/updates/notes/html.ts';
import { parseNotes, shorten } from '../../src/updates/notes/parse.ts';
import { readSignals } from '../../src/updates/notes/signals.ts';
import { parseRef, sourceOf } from '../../src/updates/registry/ref.ts';
import { createHome } from '../updates/home.ts';
import { tagCases } from '../updates/tags.cases.ts';
import { createWorld } from '../updates/world.ts';

const count = Number(process.argv[2] ?? 40);
const recorded: Record<string, string[]> = JSON.parse(
  readFileSync(new URL('../updates/fixtures/tags.json', import.meta.url), 'utf8'),
);
const world = createWorld();
const chosen = tagCases.filter((_, i) => i % Math.max(1, Math.floor(tagCases.length / count)) === 0).slice(0, count);
for (const [image] of chosen) {
  const ref = parseRef(image)!;
  const list = recorded[sourceOf(ref)]!;
  world.image(
    `${ref.host}/${ref.path}`,
    Object.fromEntries(list.map((tag, i) => [tag, { at: new Date(Date.UTC(2026, 0, 1) + i * MINUTE).toISOString() }])),
  );
}
const hosts = new Map<string, number>();
const fetched = world.fetch;
const home = await createHome({
  world: {
    ...world,
    fetch(input: string | URL | Request, init?: RequestInit) {
      const { host } = new URL(String(input));
      hosts.set(host, (hosts.get(host) ?? 0) + 1);
      return fetched(input, init);
    },
  },
  seed: (one) => {
    for (const [i, [image]] of chosen.entries()) one.app(`app${i}`, image);
    one.core.settings.save({} as never);
  },
});
await home.call('updates.rules', { small: 'manual', major: 'manual' });
const pass = async (time: number, step: number) => {
  const end = home.clock.time + time;
  let most = 0;
  while (home.clock.time < end) {
    const before = [...hosts.values()].reduce((a, b) => a + b, 0);
    await home.round(step);
    most = Math.max(most, [...hosts.values()].reduce((a, b) => a + b, 0) - before);
  }
  const all = Object.fromEntries([...hosts].sort((a, b) => b[1] - a[1]));
  hosts.clear();
  return { total: Object.values(all).reduce((a, b) => a + b, 0), mostIn: `${most} per ${step / MINUTE} min`, all };
};
console.log(
  'apps',
  chosen.length,
  'on Docker Hub',
  chosen.filter(([image]) => parseRef(image)!.host === 'docker.io').length,
);
console.log('first hour', await pass(HOUR + 5 * MINUTE, MINUTE));
await pass(DAY, 10 * MINUTE);
console.log('a normal day', await pass(DAY, 10 * MINUTE));
console.log('offers', home.waiting().length);
const size = home.core.db.get<{ size: number }>('SELECT sum(length(value)) AS size FROM updates_cache')!.size;
globalThis.gc?.();
console.log(
  'cache',
  `${(size / 1e6).toFixed(1)} MB`,
  'heap',
  `${(process.memoryUsage().heapUsed / 1e6).toFixed(0)} MB`,
);
for (const [name, text] of Object.entries({
  spaces: ' '.repeat(64_000),
  brackets: '- '.concat('[('.repeat(32_000)),
  dashes: `- ${'-: '.repeat(21_000)}`,
  people: `- ${'@a '.repeat(21_000)}x`,
  capitals: `## Breaking\n- ${'A_'.repeat(32_000)}`,
  migrate: `- ${'migrate database '.repeat(3_700)}`,
  stars: `- ${'*_'.repeat(32_000)}`,
  words: `- ${'downgrade not '.repeat(4_500)}`,
})) {
  const from = performance.now();
  const lines = parseNotes(text);
  shorten(lines);
  readSignals(lines, [text]);
  console.log('worst case', name, `${(performance.now() - from).toFixed(0)} ms`);
}
for (const [name, text] of Object.entries({
  nav: '<nav '.repeat(200_000),
  links: '<a href="https://a.example" '.repeat(36_000),
  headings: '<h2>'.repeat(250_000),
  code: '<code>x'.repeat(140_000),
})) {
  const from = performance.now();
  htmlToMarkdown(text);
  console.log('worst page', name, `${(performance.now() - from).toFixed(0)} ms`);
}
home.updates.stop?.(home.core);
process.exit(0);
