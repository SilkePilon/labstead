import type { Draft } from '@labstead/protocol';
import { createAssistant } from '../../../src/assistant/index.ts';
import { createHome } from '../home.ts';
import { offers } from './cases.ts';
import { fillMore } from './data.ts';

const [address = 'http://127.0.0.1:17434', model = 'qwen3.5:4b'] = process.argv.slice(2);
const asks: [ask: string, good: (draft: Draft) => boolean][] = [
  ['Energy cost per machine', (one) => one.recipe?.reads === 'machine.power.cost'],
  ['How many apps are down?', (one) => one.recipe?.reads === 'app.count' && /down/.test(one.recipe.filter ?? '')],
  [
    'List of volumes with the least free space',
    (one) =>
      one.recipe?.reads === 'volume.used.left' && one.recipe.sort === 'lowest' && one.recipe.shows.includes('list'),
  ],
  ['Certificates that expire soon', (one) => /^certificate\.(expiresAt|count)$/.test(one.recipe?.reads ?? '')],
  ['Most restarts today', (one) => one.recipe?.reads === 'app.restarts'],
  [
    'Temperature of all machines',
    (one) => one.ready?.kind === 'temperature' || one.recipe?.reads === 'machine.temperature',
  ],
  ['A pink widget with a picture of a cat', (one) => !one.recipe],
];
await Promise.all(
  asks.map(async ([ask, good]) => {
    const home = createHome({ api: 'openai-compatible', models: [{ id: model, name: model, for: 'chat' }] });
    fillMore(home);
    const entry = home.plugins.loaded('brain')!.entry;
    Object.assign(entry.assistant!, { paid: false, effort: 'none' });
    entry.connect!.fields.address = { type: 'address' };
    const { connections } = home.plugins;
    home.plugins.connections = () =>
      connections().map((one) => (one.id === 'brain-1' ? { ...one, fields: { address } } : one));
    await createAssistant(home).start!(home);
    const who = home.user('alex', 'admin');
    const from = performance.now();
    const work = home.handlers['assistant.draft']!({ ask, widgets: offers }, who, AbortSignal.timeout(50_000));
    const draft = await Promise.resolve(work).catch(
      (error: Error) => ({ recipe: null, steps: [], text: `FAULT ${error.message}`, faults: ['x'] }) as Draft,
    );
    const ok = !draft.text.startsWith('FAULT') && good(draft);
    console.log(
      `${ok ? 'ok  ' : 'FAIL'} ${Math.round((performance.now() - from) / 100) / 10} s ${ask}\n     ${JSON.stringify(draft.recipe ?? draft.ready ?? null)}\n     ${draft.text.replace(/\n+/g, ' / ').slice(0, 300)}`,
    );
  }),
);
process.exit(0);
