import {
  choice,
  choices,
  count,
  duration,
  energy,
  flag,
  number,
  percent,
  power,
  ref,
  rows,
  state,
  text,
  time,
} from '../fields.ts';
import { defineKind } from '../kind.ts';
import { pause, resume, start } from './actions.ts';
import { jobStates, reachableStates, todoStates } from './states.ts';

export const light = defineKind({
  id: 'light',
  name: 'Light',
  plural: 'Lights',
  what: 'A light or switched plug',
  icon: 'lamp',
  group: 'Home',
  state: 'state',
  facts: ['level', 'room'],
  fields: {
    state: state({ online: ['Online', 'ok'], offline: ['Offline', 'off'] }),
    on: flag(),
    level: percent({ optional: true, what: 'Brightness. Left out when it cannot be dimmed' }),
    modes: choices(
      { temperature: 'Color temperature', color: 'Color' },
      { optional: true, hidden: true, what: 'What can be changed besides the brightness' },
    ),
    temperature: number({
      optional: true,
      unit: 'K',
      label: 'Color temperature',
      what: 'Left out while a color is on',
    }),
    color: text({ optional: true, example: '#ffb46b', what: 'Left out while it is white' }),
    type: choice({ light: 'Light', plug: 'Plug', group: 'Group' }, { optional: true }),
    room: text({ optional: true }),
    icon: text({ optional: true, hidden: true }),
    order: number({ optional: true, hidden: true, what: 'Place in lists, the lowest number first' }),
  },
  actions: {
    set: {
      name: 'Set light',
      icon: 'bulb',
      permission: 'devices',
      input: {
        on: flag({ optional: true }),
        level: percent({ optional: true }),
        temperature: number({ optional: true, unit: 'K', label: 'Color temperature', min: 1500, max: 9000 }),
        color: text({ optional: true, example: '#ffb46b' }),
      },
      busy: 'Applying…',
      done: 'Changed',
    },
  },
});

export const sensor = defineKind({
  id: 'sensor',
  name: 'Sensor',
  plural: 'Sensors',
  what: 'A measurement or a yes or no from a device in the house',
  icon: 'thermometer',
  group: 'Home',
  state: 'state',
  facts: ['value', 'battery'],
  fields: {
    state: state({ online: ['Online', 'ok'], offline: ['Offline', 'look'] }),
    type: choice({
      temperature: 'Temperature',
      humidity: 'Humidity',
      air: 'Air quality',
      light: 'Brightness',
      power: 'Power',
      motion: 'Motion',
      door: 'Door or window',
      water: 'Water leak',
      smoke: 'Smoke',
      lock: 'Lock',
      alarm: 'Alarm system',
      other: 'Other',
    }),
    value: number({ optional: true, history: true }),
    unit: text({ optional: true }),
    active: flag({
      optional: true,
      what: 'For motion, doors, leaks and smoke, a lock that is open and an alarm that is armed',
    }),
    battery: percent({ optional: true, better: 'high' }),
    room: text({ optional: true }),
    order: number({ optional: true, hidden: true, what: 'Place in lists, the lowest number first' }),
    changedAt: time({ optional: true }),
  },
  watch: {
    battery: {
      field: 'battery',
      below: 20,
      limit: 'battery',
      title: 'Battery of {name}',
      why: '{battery}',
      tone: 'look',
    },
    offline: { field: 'state', is: ['offline'], for: '6h', title: '{name} is offline', tone: 'look' },
  },
});

export const scene = defineKind({
  id: 'scene',
  name: 'Scene',
  plural: 'Scenes',
  what: 'A scene or script that can be started',
  icon: 'bulb',
  group: 'Home',
  facts: ['room', 'usedAt'],
  fields: {
    room: text({ optional: true }),
    usedAt: time({ optional: true, label: 'Last use' }),
  },
  actions: {
    run: { ...start('devices'), busy: 'Starting…', done: 'Started' },
  },
});

export const powerMeter = defineKind({
  id: 'powerMeter',
  name: 'Power meter',
  plural: 'Power meters',
  what: 'Measured power of one device, a group or the whole lab',
  icon: 'power',
  group: 'Home',
  facts: ['power', 'energy'],
  fields: {
    power: power({ history: true }),
    energy: energy({ optional: true, history: true, counter: true }),
    measures: choice({
      total: 'Whole lab',
      machine: 'Machine',
      storage: 'Storage',
      network: 'Network',
      other: 'Other',
    }),
    within: ref('powerMeter', { optional: true, label: 'Part of', what: 'The meter that already counts this one' }),
  },
});

export const camera = defineKind({
  id: 'camera',
  name: 'Camera',
  plural: 'Cameras',
  what: 'A camera with its detections. Images are never read',
  icon: 'video',
  group: 'Home',
  permission: ['devices', 'logs'],
  state: 'state',
  facts: ['detections', 'detectedAt'],
  fields: {
    state: state(reachableStates),
    recording: flag({ optional: true }),
    detections: count({ optional: true, history: true, counter: true }),
    detectedAt: time({ optional: true, label: 'Last detection' }),
    byType: rows({ type: text({ example: 'Person' }), count: count() }, { optional: true, label: 'Detections today' }),
  },
  watch: {
    offline: { field: 'state', is: ['offline'], for: '5m', title: 'Camera {name} is offline', tone: 'look' },
  },
  actions: {
    record: { name: 'Start recording', icon: 'play', permission: 'devices', busy: 'Starting…', done: 'Recording' },
    stopRecord: { name: 'Stop recording', icon: 'stop', permission: 'devices', busy: 'Stopping…', done: 'Stopped' },
  },
});

export const printer = defineKind({
  id: 'printer',
  name: 'Printer',
  plural: 'Printers',
  what: 'A paper or 3D printer with its current job',
  icon: 'box',
  group: 'Home',
  state: 'state',
  facts: ['progress', 'timeLeft'],
  fields: {
    state: state({ ...jobStates, offline: ['Offline', 'off'] }, { what: 'Scheduled while it waits for a job' }),
    type: choice({ paper: 'Paper', threeD: '3D' }),
    job: text({ optional: true }),
    progress: percent({ optional: true }),
    timeLeft: duration({ optional: true }),
    supplies: rows({ name: text(), left: percent({ better: 'high' }) }, { optional: true }),
    problem: text({ optional: true }),
  },
  watch: {
    failed: { field: 'state', is: ['failed'], title: '{name} stopped', why: '{problem}', tone: 'look' },
  },
  actions: {
    pause: pause('devices'),
    resume: resume('devices'),
    cancel: {
      name: 'Cancel print',
      icon: 'close',
      permission: 'devices',
      strong: true,
      confirm: 'Cancel the print on {name}?',
      busy: 'Canceling…',
      done: 'Canceled',
    },
  },
});

export const grid = defineKind({
  id: 'grid',
  name: 'Power grid',
  plural: 'Power grid',
  what: 'How green the power of the country or region is',
  icon: 'leaf',
  group: 'Home',
  single: true,
  facts: ['renewable', 'carbon'],
  fields: {
    renewable: percent({ history: true, better: 'high' }),
    carbon: number({ optional: true, history: true, unit: 'g/kWh', label: 'CO₂', better: 'low' }),
    region: text({ optional: true }),
    mix: rows(
      {
        source: choice({
          wind: 'Wind',
          solar: 'Solar',
          water: 'Hydro',
          biomass: 'Biomass',
          nuclear: 'Nuclear',
          gas: 'Gas',
          coal: 'Coal',
          oil: 'Oil',
          other: 'Other',
        }),
        share: percent(),
      },
      { optional: true },
    ),
    forecast: rows({ at: time(), renewable: percent() }, { optional: true, what: 'One row per hour' }),
  },
});

export const todo = defineKind({
  id: 'todo',
  name: 'To-do',
  plural: 'To-dos',
  what: 'Something that waits for a person, such as a task, a chore or food that expires',
  icon: 'check',
  group: 'Home',
  permission: ['devices', 'logs'],
  state: 'state',
  facts: ['dueAt', 'place'],
  fields: {
    state: state(todoStates, { what: 'Overdue when the day or time has passed' }),
    type: choice({
      task: 'Task',
      chore: 'Chore',
      shopping: 'Shopping list',
      meal: 'Meal',
      expiry: 'Expiry date',
      maintenance: 'Maintenance',
      warranty: 'Warranty',
      bill: 'Bill',
      other: 'Other',
    }),
    dueAt: time({ optional: true, label: 'Due', what: 'For a whole day 12:00 of that day. Left out without a date' }),
    wholeDay: flag({ optional: true, hidden: true, what: 'True when there is a day, but no time' }),
    place: text({ optional: true, example: 'Kitchen', what: 'Project, list, room or meal it belongs to' }),
    count: count({ optional: true, label: 'Open items', what: 'When it stands for several, such as a shopping list' }),
  },
  actions: {
    complete: {
      name: 'Complete',
      icon: 'check',
      permission: 'devices',
      busy: 'Completing…',
      done: 'Completed',
    },
  },
});
