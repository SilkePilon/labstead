import type { PluginState } from '@labstead/protocol';
import type { Json } from '@labstead/sdk';
import type { FileSection } from '../core.ts';
import type { StoredState } from './rows.ts';

type Tuned = Pick<StoredState, 'refresh' | 'keep' | 'updates' | 'alerts'>;
interface Needs {
  states(): PluginState[];
  usual(id: string): Tuned;
  turn(id: string, on: boolean): Promise<void>;
  save(id: string, tuned: Tuned): void;
}

const optionsOf = (state: Tuned, usual: Tuned) =>
  [
    state.refresh !== usual.refresh && state.refresh !== null && `every ${state.refresh}s`,
    state.keep !== usual.keep && `keep ${state.keep} days`,
    state.updates !== usual.updates && `updates ${state.updates}`,
    state.alerts !== usual.alerts && `alerts ${state.alerts ? 'on' : 'off'}`,
  ].filter((option) => option !== false);
const lineOf = (id: string, options: string[]) => (options.length > 0 ? `${id} (${options.join(', ')})` : id);

function tuned(text: string, usual: Tuned): Tuned {
  const next = { ...usual };
  for (const part of text
    .split(',')
    .map((one) => one.trim())
    .filter(Boolean)) {
    const [, word, amount] = /^(every|keep) (\d+)(?:s| days?)?$/.exec(part) ?? [];
    const [, updates] = /^updates (auto|ask|off)$/.exec(part) ?? [];
    const [, alerts] = /^alerts (on|off)$/.exec(part) ?? [];
    if (word === 'every' && Number(amount) >= 5) next.refresh = Number(amount);
    else if (word === 'keep' && Number(amount) >= 1 && Number(amount) <= 3650) next.keep = Number(amount);
    else if (updates) next.updates = updates as Tuned['updates'];
    else if (alerts) next.alerts = alerts === 'on';
    else throw new Error(`Unknown option “${part}”`);
  }
  return next;
}

export const pluginsSection = ({ states, usual, turn, save }: Needs): FileSection => {
  const write = (state: PluginState) => lineOf(state.id, optionsOf(state, usual(state.id)));
  return {
    key: 'plugins',
    write: () =>
      states()
        .filter(({ on }) => on)
        .map(write),
    read(value: Json | undefined, line) {
      if (value === undefined) return { faults: [], changes: [], apply() {} };
      if (value !== null && !Array.isArray(value))
        return { faults: [{ line: line('plugins'), text: 'Expected a list of plugins' }], changes: [], apply() {} };
      const faults: { line: number; text: string }[] = [];
      const changes: string[] = [];
      const wanted = new Map<string, Tuned>();
      const known = new Map(states().map((state) => [state.id, state]));
      (value ?? []).forEach((one, index) => {
        try {
          const [, id = '', options = ''] = /^([\w-]+)(?:\s*\((.*)\))?$/.exec(String(one).trim()) ?? [];
          const state = known.get(id);
          if (!state) throw new Error(`Unknown plugin “${String(one)}”`);
          const next = tuned(options, usual(id));
          wanted.set(id, next);
          const after = lineOf(id, optionsOf(next, usual(id)));
          if (!state.on) changes.push(`${after}: on`);
          else if (after !== write(state)) changes.push(`${write(state)} to ${after}`);
        } catch (error) {
          faults.push({ line: line('plugins', index), text: error instanceof Error ? error.message : String(error) });
        }
      });
      const off = [...known.values()].filter(({ id, on }) => on && !wanted.has(id)).map(({ id }) => id);
      if (faults.length === 0) for (const id of off) changes.push(`${id}: off`);
      return {
        faults,
        changes,
        async apply() {
          for (const [id, next] of wanted) {
            await turn(id, true);
            save(id, next);
          }
          for (const id of off) await turn(id, false);
        },
      };
    },
  };
};
