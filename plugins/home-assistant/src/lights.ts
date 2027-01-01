import { type Draft, HostError, type light } from '@labstead/sdk';
import type { House, Thing } from './house.ts';
import type { Session } from './session.ts';
import { isGone, numberOf } from './states.ts';

type LightItem = Draft<typeof light>;
export interface Lamp {
  thing: Thing;
  type: NonNullable<LightItem['type']>;
}
export interface Wanted {
  on?: boolean;
  level?: number;
  temperature?: number;
  color?: string;
}

const lampWord = /\b(lights?|lamps?|bulbs?|lanterns?|chandelier)\b|lightbulb|(ceiling|floor|desk|wall)-light/i;
const plugWord = /\b(plugs?|outlets?|sockets?)\b|power-socket|power-plug/i;
const mainWord = /^(switch|relay)\b/i;
const colorModes = new Set(['hs', 'rgb', 'rgbw', 'rgbww', 'xy']);

const isGroup = ({ state }: Thing) => Array.isArray(state.a.entity_id);

function switchType(thing: Thing, beside: Thing[]): Lamp['type'] | undefined {
  const { state, own, name } = thing;
  const words = `${(own ?? '') || name} ${state.a.icon ?? ''}`;
  if (lampWord.test(words)) return isGroup(thing) ? 'group' : 'light';
  if (isGroup(thing)) return 'group';
  if (state.a.device_class === 'outlet' || plugWord.test(words)) return 'plug';
  const measured = beside.some(({ domain, state: { a } }) => domain === 'sensor' && a.device_class === 'power');
  return measured && (!own || mainWord.test(own)) ? 'plug' : undefined;
}

export const planLights = ({ things, byDevice }: House): Lamp[] =>
  [...things.values()].flatMap((thing): Lamp[] => {
    if (thing.hidden || thing.quiet) return [];
    if (thing.domain === 'light') return [{ thing, type: isGroup(thing) ? 'group' : 'light' }];
    if (thing.domain !== 'switch') return [];
    const type = switchType(thing, byDevice.get(thing.device?.id ?? '') ?? []);
    return type ? [{ thing, type }] : [];
  });

const icons: [RegExp, string][] = [
  [/sofa/, 'sofa'],
  [/bed(?!room-off)/, 'bed'],
  [/television|\btv\b/, 'tv'],
  [/desk/, 'desk'],
  [/stove|fridge|kitchen|countertop/, 'kitchen'],
  [/tree|flower|grass|pine/, 'tree'],
  [/ceiling|chandelier/, 'ceiling'],
  [/lamp/, 'lamp'],
  [/door/, 'door'],
  [/fan/, 'fan'],
  [/shower|bath/, 'bath'],
];
const iconOf = (icon: string | undefined) => icon && icons.find(([words]) => words.test(icon))?.[1];

const hexOf = (rgb: unknown) =>
  Array.isArray(rgb) && rgb.length === 3
    ? `#${rgb.map((part) => Number(part).toString(16).padStart(2, '0')).join('')}`
    : undefined;

const modesOf = ({ state }: Thing) => (state.a.supported_color_modes ?? []) as string[];
const lastLevel = new Map<string, number>();

function look(thing: Thing): Partial<LightItem> {
  const { id, state } = thing;
  const supported = modesOf(thing);
  const modes = [
    ...(supported.includes('color_temp') ? (['temperature'] as const) : []),
    ...(supported.some((mode) => colorModes.has(mode)) ? (['color'] as const) : []),
  ];
  const dims = supported.some((mode) => mode !== 'onoff');
  const brightness = numberOf(state.a.brightness);
  if (brightness) lastLevel.set(id, Math.max(1, Math.round((brightness / 255) * 100)));
  const isColored = colorModes.has(String(state.a.color_mode));
  return {
    level: dims ? (lastLevel.get(id) ?? 0) : undefined,
    modes: modes.length > 0 ? modes : undefined,
    temperature: isColored ? undefined : numberOf(state.a.color_temp_kelvin),
    color: isColored ? hexOf(state.a.rgb_color) : undefined,
  };
}

const nameOf = ({ device, own, name }: Thing) => {
  const owner = device?.name_by_user ?? device?.name;
  return owner && own && /^(switch|relay)$/i.test(own) && name.startsWith(owner) ? owner : name;
};

export const lightItems = (lamps: Lamp[], link: (thing: Thing) => string): LightItem[] =>
  lamps.map(({ thing, type }) => ({
    id: thing.id,
    name: nameOf(thing),
    link: link(thing),
    state: isGone(thing.state) ? 'offline' : 'online',
    on: thing.state.s === 'on',
    type,
    room: thing.room,
    order: thing.place,
    icon: iconOf(thing.state.a.icon),
    ...(thing.domain === 'light' ? look(thing) : {}),
  }));

export function requestFor(id: string, { on, level, temperature, color }: Wanted): [service: string, data: object] {
  if (on === false || level === 0) return ['turn_off', {}];
  if (!id.startsWith('light.')) return ['turn_on', {}];
  const rgb = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color ?? '');
  if (color !== undefined && !rgb) throw new HostError('input', 'Write the color as #ffb46b');
  return [
    'turn_on',
    {
      ...(level === undefined ? {} : { brightness_pct: Math.round(level) }),
      ...(rgb ? { rgb_color: rgb.slice(1).map((part) => Number.parseInt(part, 16)) } : {}),
      ...(temperature === undefined || rgb ? {} : { color_temp_kelvin: Math.round(temperature) }),
    },
  ];
}

export async function setLight(session: Session, id: string, wanted: Wanted): Promise<void> {
  const [service, data] = requestFor(id, wanted);
  await session.service(id.slice(0, id.indexOf('.')), service, id, data);
}
