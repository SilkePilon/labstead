import type { Draft, printer } from '@labstead/sdk';
import type { House, Thing } from './house.ts';
import { amountOf, isKnown, numberOf, timeOf } from './states.ts';

type PrinterItem = Draft<typeof printer>;
interface Model {
  type: PrinterItem['type'];
  state: string;
  progress?: string;
  job?: string;
  end?: string;
  minutes?: string;
}
export interface Printer {
  id: string;
  name: string;
  model: Model;
  parts: Thing[];
}

const models: Record<string, Model> = {
  ipp: { type: 'paper', state: 'printer' },
  prusalink: { type: 'threeD', state: 'printer_state', progress: 'progress', job: 'filename', end: 'print_finish' },
  octoprint: { type: 'threeD', state: 'status', job: 'file_name' },
  bambu_lab: {
    type: 'threeD',
    state: 'print_status',
    progress: 'print_progress',
    job: 'subtask_name',
    minutes: 'remaining_time',
  },
};
const states: [RegExp, PrinterItem['state']][] = [
  [/^(printing|running|prepar|busy|starting|finishing|resuming|slicing|pausing|cancelling)/, 'running'],
  [/^(paused?|error|attention|failed|stopped)/, 'failed'],
  [/^(finish|finished|success)$/, 'succeeded'],
  [/^(offline|open_serial|detect_serial|connecting)$/, 'offline'],
];
const problems: Record<string, string> = {
  pause: 'The print is paused',
  paused: 'The print is paused',
  attention: 'The printer needs attention',
};

export const planPrinters = ({ byDevice }: House): Printer[] =>
  [...byDevice.values()].flatMap((parts): Printer[] => {
    const state = parts.find(({ platform, key }) => models[platform ?? '']?.state === key && key !== undefined);
    if (!state) return [];
    const model = models[state.platform!]!;
    return [{ id: state.id, name: state.device!.name_by_user ?? state.device!.name ?? state.name, model, parts }];
  });

const words = (text: unknown) => (typeof text === 'string' && text && text !== 'none' ? text : undefined);

export const printerItems = (printers: Printer[], link: (thing: Thing) => string): PrinterItem[] =>
  printers.map(({ id, name, model, parts }) => {
    const part = (key: string | undefined) => (key ? parts.find((one) => one.key === key) : undefined);
    const main = part(model.state)!;
    const { s, a } = main.state;
    const state = isKnown(main.state) ? (states.find(([words]) => words.test(s))?.[1] ?? 'scheduled') : 'offline';
    const isBusy = state === 'running' || problems[s] === problems.paused;
    const job = part(model.job);
    const progress = part(model.progress);
    const end = part(model.end);
    const minutes = part(model.minutes);
    const left = end ? timeOf(end.state.s) : undefined;
    const rest = minutes && amountOf(minutes.state);
    const hoursLeft = minutes?.state.a.unit_of_measurement === 'h' ? 60 : 1;
    const supplies = parts.flatMap((one) => {
      const value = one.key === 'marker' ? numberOf(one.state.s) : undefined;
      return value === undefined ? [] : [{ name: one.own || one.name, left: value }];
    });
    return {
      id,
      name,
      link: link(main),
      type: model.type,
      state,
      job: isBusy && job && isKnown(job.state) ? job.state.s : undefined,
      progress: isBusy && progress ? amountOf(progress.state) : undefined,
      timeLeft: isBusy
        ? left !== undefined
          ? Math.max(0, left - Date.now())
          : rest === undefined
            ? undefined
            : rest * hoursLeft * 60_000
        : undefined,
      supplies: supplies.length > 0 ? supplies : undefined,
      problem: state === 'failed' ? (words(a.state_message) ?? problems[s]) : undefined,
    };
  });
