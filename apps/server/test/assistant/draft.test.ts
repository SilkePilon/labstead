import type { Draft, MadeWidget } from '@labstead/protocol';
import { describe, expect, it } from 'vitest';
import { createAssistant } from '../../src/assistant/index.ts';
import { readFor } from '../../src/assistant/recipes.ts';
import { createSight } from '../../src/assistant/tools/sight.ts';
import { createHome } from './home.ts';
import { type Move, scripted } from './script.ts';

const signal = new AbortController().signal;
const setup = async (moves: Parameters<typeof scripted>[0], options = {}) => {
  const home = createHome(options);
  const script = scripted(moves);
  await createAssistant(home, script.open).start!(home);
  const alex = home.user('alex', 'admin');
  const draft = (input: object) => home.handlers['assistant.draft']!(input as never, alex, signal) as Promise<Draft>;
  const keep = (input: object, who = alex) =>
    home.handlers['assistant.keep']!(input as never, who, signal) as Promise<MadeWidget>;
  return { home, script, alex, draft, keep };
};
const make = (recipe: object): Move => ({ calls: [{ name: 'make_widget', input: recipe }] });
const hottest = { title: 'Hottest', reads: 'machine.temperature', shows: ['number', 'line', 'bars'], size: 'small' };

describe('widgets made by the assistant', () => {
  it('sends faults back until the recipe is right', async () => {
    const { draft, script } = await setup([
      make({ ...hottest, title: 'Temperature of all machines', color: 'red' }),
      (prompt) => {
        expect(prompt).toContain('13 is the most at size small');
        return make(hottest);
      },
      (prompt) => {
        expect(prompt).toContain('Shows: 61°C (Mini PC). 3 rows: Mini PC 61°C, Raspberry Pi 52°C, NAS 39°C');
        return { text: 'Mini PC is the warmest at 61°C.' };
      },
    ]);
    expect(await draft({ ask: 'Which machine is the hottest?' })).toEqual({
      recipe: hottest,
      text: 'Mini PC is the warmest at 61°C.',
      faults: [],
      steps: [
        { icon: 'shield', text: 'Corrected the design' },
        { icon: 'eye', text: 'Read temperature of machines' },
        { icon: 'box', text: 'Made the widget' },
      ],
    });
    expect(script.prompts[0]!.tools!.map((tool) => tool.name)).toEqual(['make_widget', 'no_widget']);
  });
  it('uses a ready widget when there is one', async () => {
    const { draft } = await setup([
      { calls: [{ name: 'use_ready_widget', input: { widget: 'temperature' } }] },
      { text: 'The widget Temperature already shows this.' },
    ]);
    const widgets = [{ kind: 'temperature', name: 'Temperature', what: 'All temperatures', sizes: ['2x1'] }];
    expect(await draft({ ask: 'Temperatures', widgets })).toMatchObject({
      recipe: null,
      ready: { kind: 'temperature', name: 'Temperature' },
    });
  });
  it('takes the nearest source that has data when the exact one is empty', async () => {
    const machines = { title: 'Energy cost', reads: 'machine.power.cost', shows: ['list'], size: 'large' };
    const whole = { title: 'Energy cost', reads: 'ups.power.cost', shows: ['number', 'line'], size: 'medium' };
    const { home, draft } = await setup([
      (prompt) => {
        expect(prompt).toContain('power! (power');
        return make(machines);
      },
      (prompt) => {
        expect(prompt).toContain('nothing has machine.power now');
        expect(prompt).toContain('data of the same type: ups.power');
        return make(whole);
      },
      (prompt) => {
        expect(prompt).toContain('1 row: APC');
        return { text: 'No machine reports its own power. This shows the cost of everything behind the UPS.' };
      },
    ]);
    const all = home.items.all('machine') as unknown as Record<string, unknown>[];
    home.put(
      'machine',
      all.map(({ power: _, ...machine }) => machine),
    );
    home.put('ups', [{ id: 'apc', name: 'APC', state: 'online', onBattery: false, charge: 100, load: 10, power: 90 }]);
    expect(await draft({ ask: 'Energy cost per machine' })).toMatchObject({
      recipe: whole,
      steps: [
        { icon: 'eye', text: 'Read power cost per month of UPSes' },
        { icon: 'box', text: 'Made the widget' },
      ],
    });
  });
  it('tells which plugin is missing', async () => {
    const { home, draft } = await setup([
      { calls: [{ name: 'no_widget', input: { why: 'Nothing here knows streams', plugin: 'Player' } }] },
      { text: 'This data comes from Player.' },
    ]);
    const all = home.plugins.connections();
    home.plugins.connections = () => all.filter((one) => one.plugin !== 'player');
    expect(await draft({ ask: 'Who is watching?' })).toMatchObject({
      recipe: null,
      plugin: { id: 'player', name: 'Player' },
    });
  });
  it('gives up after five wrong recipes', async () => {
    const { draft, script } = await setup([make({ ...hottest, reads: 'machine.mood' })]);
    const answer = await draft({ ask: 'Mood' }).catch((error) => error);
    expect(script.used()).toBeLessThanOrEqual(8);
    expect(answer).toMatchObject({ status: 502 });
  });
  it('can make a widget of a question', async () => {
    const { home, alex } = await setup([{ text: 'x' }]);
    const sight = createSight(home, alex.me);
    const reading = await readFor(
      home,
      sight,
      { title: 'Images', reads: 'engine:images.size', shows: ['list'], size: 'medium' },
      alex,
    );
    expect(reading).toMatchObject({ rows: [{ name: 'immich', says: { value: '2.1', unit: 'GB' } }, { value: 1e9 }] });
  });
});

describe('keeping widgets', () => {
  it('keeps and changes them, by hand too', async () => {
    const { home, keep } = await setup([{ text: 'x' }]);
    const made = await keep({ recipe: hottest, talk: [{ ask: 'Hottest?', steps: [], text: 'Mini PC.' }] });
    expect(made.by).toBe('Claude');
    const next = await keep({ id: made.id, recipe: { ...hottest, size: 'medium', title: 'Hottest machine' } });
    expect(next).toMatchObject({ id: made.id, by: 'Claude', recipe: { title: 'Hottest machine' } });
    home.put_({ on: false });
    expect((await keep({ recipe: hottest })).by).toBe('alex');
    await expect(keep({ recipe: { ...hottest, title: 'Temperature of machines' } })).rejects.toMatchObject({
      status: 422,
    });
    await expect(keep({ recipe: { ...hottest, reads: 'machine.uuid' } })).rejects.toMatchObject({ status: 422 });
  });
});
