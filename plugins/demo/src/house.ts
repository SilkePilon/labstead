import type { Draft } from '@labstead/sdk';
import type { camera, grid, light, printer, scene, sensor, todo } from '@labstead/sdk/kinds';
import { dice, level, rhythmAt, seedOf, today } from './noise.ts';
import { DAY, dayOf, FIRST_DAY, HOUR, hourOf, MINUTE, startOfDay } from './time.ts';
import type { World } from './world.ts';

interface LightSpec {
  id: string;
  name: string;
  room: string;
  icon: string;
  plug?: boolean;
  modes?: ('temperature' | 'color')[];
  temperature?: number;
  hours: [from: number, to: number][];
  level: number;
}
const lamps: LightSpec[] = [
  {
    id: 'living',
    name: 'Living room',
    room: 'Living room',
    icon: 'sofa',
    modes: ['temperature', 'color'],
    temperature: 2700,
    hours: [[6.2, 23.8]],
    level: 60,
  },
  {
    id: 'kitchen',
    name: 'Kitchen',
    room: 'Kitchen',
    icon: 'kitchen',
    modes: ['temperature'],
    temperature: 4000,
    hours: [
      [6.6, 9.1],
      [11.8, 13.3],
      [17.5, 19.6],
    ],
    level: 90,
  },
  {
    id: 'desk',
    name: 'Desk',
    room: 'Office',
    icon: 'lamp',
    modes: ['temperature', 'color'],
    temperature: 3600,
    hours: [[8, 17.4]],
    level: 85,
  },
  {
    id: 'dining',
    name: 'Dining table',
    room: 'Kitchen',
    icon: 'ceiling',
    hours: [
      [7, 8.2],
      [18, 19.3],
    ],
    level: 70,
  },
  {
    id: 'hall',
    name: 'Hall',
    room: 'Hall',
    icon: 'door',
    hours: [
      [0, 8.6],
      [15.8, 24],
    ],
    level: 25,
  },
  { id: 'bedroom', name: 'Bedroom', room: 'Bedroom', icon: 'bed', hours: [[22.2, 23.6]], level: 30 },
  {
    id: 'garden',
    name: 'Garden',
    room: 'Garden',
    icon: 'tree',
    plug: true,
    hours: [
      [0, 8.2],
      [16.4, 24],
    ],
    level: 100,
  },
  { id: 'tv', name: 'TV', room: 'Living room', icon: 'tv', plug: true, hours: [[19.5, 23.2]], level: 100 },
];
export interface LightMark {
  on: boolean;
  level?: number;
  temperature?: number;
  color?: string;
}
const NEW_DAY = 4 * HOUR;

export const lightAt = (world: World, id: string): LightMark => {
  const spec = lamps.find((lamp) => lamp.id === id)!;
  const mark = world.store.get<LightMark>(`light:${id}`);
  if (mark && dayOf(mark.at - NEW_DAY) === dayOf(world.time - NEW_DAY))
    return { level: spec.level, temperature: mark.value.color ? undefined : spec.temperature, ...mark.value };
  const hour = hourOf(world.time);
  return {
    on: spec.hours.some(([from, to]) => hour >= from && hour < to),
    level: spec.level,
    temperature: spec.temperature,
  };
};
export const isLight = (id: string) => lamps.some((lamp) => lamp.id === id);
export const lights = (world: World): Draft<typeof light>[] =>
  lamps.map(({ id, name, room, icon, plug, modes }) => {
    const { on, level: bright, temperature, color } = lightAt(world, id);
    return {
      id,
      name,
      room,
      icon,
      app: 'homeassistant',
      state: 'online',
      on,
      level: plug ? undefined : on ? bright : 0,
      modes,
      temperature: color ? undefined : temperature,
      color,
      type: plug ? 'plug' : 'light',
    };
  });

interface SensorSpec {
  id: string;
  name: string;
  room: string;
  type: 'temperature' | 'humidity' | 'air' | 'power' | 'motion' | 'door' | 'water' | 'smoke';
  unit?: string;
  base?: number;
  swing?: number;
  battery?: number;
  drains?: number;
}
const sensorList: SensorSpec[] = [
  {
    id: 'living-temperature',
    name: 'Living room',
    room: 'Living room',
    type: 'temperature',
    unit: '°C',
    base: 20.8,
    swing: 0.03,
    battery: 84,
    drains: 300,
  },
  {
    id: 'bedroom-temperature',
    name: 'Bedroom',
    room: 'Bedroom',
    type: 'temperature',
    unit: '°C',
    base: 18.4,
    swing: 0.03,
    battery: 71,
    drains: 340,
  },
  {
    id: 'garden-temperature',
    name: 'Garden',
    room: 'Garden',
    type: 'temperature',
    unit: '°C',
    base: 6.2,
    swing: 0.4,
    battery: 52,
    drains: 260,
  },
  {
    id: 'rack-temperature',
    name: 'Rack',
    room: 'Storage room',
    type: 'temperature',
    unit: '°C',
    base: 26.4,
    swing: 0.03,
  },
  {
    id: 'bathroom-humidity',
    name: 'Bathroom',
    room: 'Bathroom',
    type: 'humidity',
    unit: '%',
    base: 58,
    swing: 0.1,
    battery: 66,
    drains: 280,
  },
  { id: 'office-air', name: 'Office', room: 'Office', type: 'air', unit: 'ppm', base: 690, swing: 0.25 },
  { id: 'washer-power', name: 'Washing machine', room: 'Bathroom', type: 'power', unit: 'W', base: 42, swing: 0.9 },
  { id: 'hall-motion', name: 'Hall', room: 'Hall', type: 'motion', battery: 78, drains: 420 },
  { id: 'front-door', name: 'Front door', room: 'Hall', type: 'door', battery: 61, drains: 500 },
  { id: 'garage-door', name: 'Garage door', room: 'Garage', type: 'door', battery: 14, drains: 400 },
  { id: 'kitchen-leak', name: 'Dishwasher', room: 'Kitchen', type: 'water', battery: 92, drains: 700 },
  { id: 'hall-smoke', name: 'Smoke alarm', room: 'Hall', type: 'smoke', battery: 88, drains: 900 },
];
const sensorOf = (id: string) => sensorList.find((one) => one.id === id)!;
export const sensorValue = (id: string, time: number) => {
  const { base, swing = 0.05 } = sensorOf(id);
  return base === undefined ? undefined : level(id, base, time, { rhythm: 'day', follows: swing * 1.4, sway: swing });
};
const batteryOf = ({ battery, drains = 400 }: SensorSpec, time: number) => {
  if (battery === undefined) return undefined;
  const passed = (((time - FIRST_DAY) / DAY) % drains) * (100 / drains);
  return battery < 20 ? Math.max(6, battery - (dayOf(time) % 9)) : Math.max(21, battery - passed * 0.5);
};
const WINDOW = 4 * MINUTE;
const activeAt = ({ id, type }: SensorSpec, time: number) => {
  if (type === 'motion') return dice(seedOf(id), Math.floor(time / WINDOW)) < 0.16 * rhythmAt('visitors', time);
  return type === 'door' && dice(seedOf(id), Math.floor(time / WINDOW)) < 0.02 * rhythmAt('visitors', time);
};
export const sensors = (world: World): Draft<typeof sensor>[] =>
  sensorList.map((spec) => ({
    id: spec.id,
    name: spec.name,
    room: spec.room,
    app: 'homeassistant',
    state: 'online',
    type: spec.type,
    value: sensorValue(spec.id, world.time),
    unit: spec.unit,
    active: spec.base === undefined ? activeAt(spec, world.time) : undefined,
    battery: batteryOf(spec, world.time),
    changedAt: world.time - (world.time % WINDOW),
  }));

export const sceneList = [
  {
    id: 'movie-night',
    name: 'Movie night',
    room: 'Living room',
    lights: { living: { on: true, level: 15 }, tv: { on: true }, hall: { on: false }, dining: { on: false } },
  },
  {
    id: 'good-morning',
    name: 'Good morning',
    room: 'Kitchen',
    lights: { kitchen: { on: true, level: 80 }, hall: { on: true, level: 40 } },
  },
  {
    id: 'all-off',
    name: 'All lights off',
    room: undefined,
    lights: Object.fromEntries(lamps.map(({ id }) => [id, { on: false }])),
  },
] satisfies { id: string; name: string; room: string | undefined; lights: Record<string, LightMark> }[];
export const scenes = (world: World): Draft<typeof scene>[] =>
  sceneList.map(({ id, name, room }, index) => ({
    id,
    name,
    room,
    app: 'homeassistant',
    usedAt: world.store.get(`scene:${id}`)?.at ?? startOfDay(dayOf(world.time) - 1) + (20 - index * 6) * HOUR,
  }));

const cameraList = [
  { id: 'front-camera', name: 'Front door', perDay: 34 },
  { id: 'garden-camera', name: 'Garden', perDay: 19 },
];
export const detections = (id: string, time: number) =>
  today(id, cameraList.find((one) => one.id === id)!.perDay, time, 'visitors');
export const cameras = (world: World): Draft<typeof camera>[] =>
  cameraList.map(({ id, name }) => {
    const count = detections(id, world.time);
    const people = Math.round(count * 0.55);
    const cars = Math.round(count * 0.3);
    return {
      id,
      name,
      state: 'online',
      recording: world.store.get<boolean>(`record:${id}`)?.value ?? true,
      detections: count,
      detectedAt:
        count > 0 ? world.time - (seedOf(`${id}${count}`) % 40) * MINUTE : startOfDay(dayOf(world.time)) - HOUR,
      byType: [
        { type: 'Person', count: people },
        { type: 'Car', count: cars },
        { type: 'Cat', count: count - people - cars },
      ],
    };
  });

const PRINT = 11 * HOUR;
export const printers = (world: World): Draft<typeof printer>[] => {
  const part = ((world.time - FIRST_DAY) % (1.5 * DAY)) / PRINT;
  const mark = world.store.get<'paused' | 'canceled'>('printer:workshop');
  const canceled = mark?.value === 'canceled' && world.time - mark.at < DAY;
  const printing = part < 1 && !canceled;
  return [
    {
      id: 'workshop',
      name: '3D printer',
      state: printing ? 'running' : 'scheduled',
      type: 'threeD',
      job: printing ? 'Cable holder' : undefined,
      progress: printing ? part * 100 : undefined,
      timeLeft: printing ? PRINT * (1 - part) : undefined,
      supplies: [{ name: 'PLA, grey', left: 62 }],
    },
    {
      id: 'office-printer',
      name: 'Office printer',
      state: 'scheduled',
      type: 'paper',
      supplies: [
        { name: 'Black', left: 41 },
        { name: 'Cyan', left: 73 },
        { name: 'Magenta', left: 69 },
        { name: 'Yellow', left: 18 },
      ],
    },
  ];
};

export const renewable = (time: number) => {
  const sun =
    Math.max(0, Math.sin(((hourOf(time) - 7.5) / 9) * Math.PI)) * (hourOf(time) > 7.5 && hourOf(time) < 16.5 ? 14 : 0);
  return Math.max(12, Math.min(96, level('grid.wind', 49, time, { follows: 0, sway: 0.55 }) + 9 + sun));
};
export const carbon = (time: number) => Math.round(520 - renewable(time) * 4.3);
export const grids = (world: World): Draft<typeof grid> => {
  const now = renewable(world.time);
  const solar = Math.max(0, now - 9 - level('grid.wind', 49, world.time, { follows: 0, sway: 0.55 }));
  const rest = 100 - now;
  const hour = world.time - (world.time % HOUR);
  return {
    id: 'grid',
    name: 'Power grid',
    renewable: now,
    carbon: carbon(world.time),
    region: 'Germany',
    mix: [
      { source: 'wind', share: now - 9 - solar },
      { source: 'solar', share: solar },
      { source: 'biomass', share: 9 },
      { source: 'gas', share: rest * 0.58 },
      { source: 'coal', share: rest * 0.34 },
      { source: 'other', share: rest * 0.08 },
    ],
    forecast: Array.from({ length: 24 }, (_, index) => ({
      at: hour + index * HOUR,
      renewable: renewable(hour + index * HOUR),
    })),
  };
};

interface TodoSpec {
  id: string;
  name: string;
  type: Draft<typeof todo>['type'];
  place?: string;
  away?: number;
  hour?: number;
  count?: number;
}
const todoList: TodoSpec[] = [
  { id: 'filter', name: 'Replace water filter', type: 'maintenance', place: 'Kitchen', away: -2 },
  { id: 'plants', name: 'Water the plants', type: 'chore', place: 'Living room', away: 0 },
  { id: 'electrician', name: 'Call the electrician', type: 'task', place: 'House', away: 0, hour: 17 },
  { id: 'yogurt', name: 'Yogurt', type: 'expiry', place: 'Fridge', away: 1 },
  { id: 'bins', name: 'Take out the bins', type: 'chore', place: 'Garden', away: 2 },
  { id: 'permit', name: 'Renew parking permit', type: 'task', place: 'House', away: 5 },
  { id: 'washer', name: 'Washing machine', type: 'warranty', place: 'Bathroom', away: 24 },
  { id: 'groceries', name: 'Groceries', type: 'shopping', count: 8 },
];
const meals = ['Lasagna', 'Pea soup', 'Pad thai', 'Pancakes', 'Chili', 'Risotto', 'Tacos'];
const PLANNED = 5;
const canComplete = ({ type }: TodoSpec) => type === 'task' || type === 'chore' || type === 'maintenance';
const noon = (day: number) => startOfDay(day) + 12 * HOUR;

export const todos = (world: World): Draft<typeof todo>[] => {
  const day = dayOf(world.time);
  const open = todoList
    .filter(({ id }) => dayOf(world.store.get(`completed:${id}`)?.at ?? 0) !== day)
    .map((spec): Draft<typeof todo> => {
      const { away, hour, ...rest } = spec;
      const dueAt =
        away === undefined ? undefined : hour === undefined ? noon(day + away) : startOfDay(day + away) + hour * HOUR;
      const isLate = away !== undefined && (away < 0 || (hour !== undefined && dueAt! < world.time));
      return {
        ...rest,
        state: isLate ? 'overdue' : 'open',
        dueAt,
        wholeDay: away !== undefined && hour === undefined,
        cannot: canComplete(spec) ? [] : ['complete'],
      };
    });
  const planned = Array.from(
    { length: PLANNED },
    (_, away): Draft<typeof todo> => ({
      id: `meal-${day + away}`,
      name: meals[(day + away) % meals.length]!,
      type: 'meal',
      state: 'open',
      place: 'Dinner',
      dueAt: noon(day + away),
      wholeDay: true,
      cannot: ['complete'],
    }),
  );
  return [...open, ...planned];
};
