import {
  bytes,
  choice,
  type Draft,
  defineKind,
  duration,
  type job,
  number,
  type PluginWidget,
  percent,
  state,
  text,
  time,
} from '@labstead/sdk';

export const conversion = defineKind({
  id: 'conversion',
  name: 'Conversion',
  plural: 'Conversions',
  what: 'A media file that is converted or checked now',
  icon: 'film',
  group: 'Media',
  permission: ['requests', 'logs'],
  state: 'state',
  facts: ['progress', 'timeLeft'],
  fields: {
    state: state({ running: ['Running', 'busy'], paused: ['Paused', 'off'] }),
    type: choice({ convert: 'Conversion', check: 'Health check' }, { optional: true }),
    progress: percent({ optional: true }),
    timeLeft: duration({ optional: true }),
    startedAt: time({ optional: true, label: 'Started' }),
    step: text({ optional: true, example: 'Convert to HEVC' }),
    worker: text({ optional: true }),
    speed: number({ optional: true, unit: 'fps' }),
    size: bytes({ optional: true, label: 'Original size' }),
    newSize: bytes({ optional: true, label: 'Expected size' }),
  },
  actions: {
    cancel: {
      name: 'Cancel conversion',
      icon: 'close',
      permission: 'jobs',
      confirm: 'Cancel {name}?',
      busy: 'Canceling…',
      done: 'Canceled',
    },
    pause: { name: 'Pause', icon: 'pause', permission: 'jobs', busy: 'Pausing…', done: 'Paused' },
    resume: { name: 'Resume', icon: 'play', permission: 'jobs', busy: 'Resuming…', done: 'Resumed' },
  },
});

export const conversionWidget: PluginWidget = {
  id: 'conversions',
  what: 'Media files that are converted now, with their progress',
  title: 'Conversions',
  reads: 'conversion.progress',
  shows: ['list'],
  sort: 'highest',
  size: 'medium',
};

export const titleOfFile = (path: unknown) =>
  String(path ?? '')
    .split(/[\\/]/)
    .at(-1)!
    .replace(/\.[a-z0-9]{2,4}$/i, '');

interface Queue {
  name?: string;
  waiting: number;
  active: number;
  failures?: number;
  paused: boolean;
  link: string;
}
export const QUEUE = 'queue';
export const queueOf = ({ name = 'Conversion queue', paused, ...counts }: Queue): Draft<typeof job> => ({
  ...{ id: QUEUE, name, ...counts },
  state: counts.active > 0 ? 'running' : paused || counts.waiting > 0 ? 'scheduled' : 'succeeded',
  enabled: !paused,
  cannot: ['run', 'stop'],
});
