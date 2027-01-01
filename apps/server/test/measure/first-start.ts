import type { Board, Discovery } from '@labstead/protocol';
import { modules, parts } from '../../src/parts.ts';
import { Stream, startTest } from '../kit/server.ts';

const limit = Number(process.argv[2] ?? 30) * 1000;
if (!process.env.DOCKER_HOST) throw new Error('Set DOCKER_HOST to the socket of the mock homelab');
const begin = performance.now();
const marks = new Set<string>();
const mark = (text: string) => {
  if (!marks.has(text)) console.log(`${((performance.now() - begin) / 1000).toFixed(1).padStart(5)} s  ${text}`);
  marks.add(text);
};
const site = await startTest({ LABSTEAD_LOG: 'info' }, { parts, modules });
mark('server answers');
const owner = await site.owner();
const stream = await Stream.open(owner, ['discovery', 'boards', 'items:app', 'connections']);
mark('owner has an account');
let doc: Discovery | undefined;
const apps = new Set<string>();
let boards: Board[] = [];
let read = 0;
const end = performance.now() + limit;
while (performance.now() < end) {
  for (; read < stream.messages.length; read++) {
    const message = stream.messages[read] as { topic: string; doc?: Discovery; set?: { id: string }[] };
    if (message.topic === 'discovery') {
      doc = message.doc!;
      for (const { name, state, version } of doc.platforms)
        if (state === 'found') mark(`platform ${name} ${version ?? ''}`);
      if (doc.at !== null && !doc.busy) mark(`first search done, ${doc.found.length} apps with a plugin`);
    }
    if (message.topic === 'items:app') {
      for (const { id } of message.set ?? []) apps.add(id);
      if (apps.size) mark('first apps on the page');
      if (apps.size >= 30) mark('30 apps on the page');
    }
    if (message.topic === 'boards') {
      boards = (message.set ?? []) as Board[];
      const count = boards[0]?.widgets.length ?? 0;
      if (count >= 15) mark(`Home is filled with ${count} widgets`);
    }
  }
  await new Promise((done) => setTimeout(done, 50));
}
console.log('\napps', apps.size);
console.log('main', doc?.main, JSON.stringify(doc?.platforms, null, 1));
for (const { plugin, name, state, address, needs, unlock, join } of doc?.found ?? [])
  console.log(plugin, name, state, address ?? '-', needs.join(','), unlock ? 'unlock' : '', join?.network ?? '');
console.log(
  'imports',
  doc?.imports
    .filter(({ ready }) => ready)
    .map(({ id }) => id)
    .join(', '),
);
for (const { id } of doc?.imports.filter(({ ready }) => ready) ?? []) {
  const before = performance.now();
  const preview = await owner.call('imports.preview', { id }).catch((error: Error) => error.message);
  console.log(`import ${id} (${Math.round(performance.now() - before)} ms)`, JSON.stringify(preview));
}
const pages = await owner.call('setup.pages', {});
console.log('pages', pages.map(({ id, widgets }) => `${id} ${widgets}`).join(', '));
console.log(
  'home',
  boards[0]?.widgets.map(({ kind, size, source }) => `${kind}${source ? `@${source}` : ''} ${size}`).join(', '),
);
stream.stop();
await site.clean();
