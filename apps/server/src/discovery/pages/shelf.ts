import type { Size } from '@labstead/protocol';
import type { Item } from '@labstead/sdk';

type Any = Item & Record<string, any>;
export type Read = (kind: string) => Any[];
type Counts = (item: Any, read: Read) => boolean;
export interface Shelved {
  reads: string | null;
  sizes: string;
  of?: string;
  counts?: Counts;
  looks?: Record<string, Counts>;
  least?: number;
  large?: number;
  by?: string;
  passes?: boolean;
  grows?: boolean;
}
const any = (reads: string | null, sizes: string, more: Omit<Shelved, 'reads' | 'sizes'> = {}): Shelved => ({
  reads,
  sizes,
  ...more,
});
const has =
  (...fields: string[]): Counts =>
  (item) =>
    fields.every((field) => item[field] !== undefined && item[field] !== null);

const OWN = new Set(['labstead', 'space']);
const SMALLEST = 1e9;
const fromPlugins: Counts = ({ from = [] }) => from.some(({ plugin }: { plugin: string }) => !OWN.has(plugin));
const isTold: Counts = ({ id }, read) => read('stat').some(({ app }) => app === id);
const isFilled: Counts = (volume) => volume.size > 0 && volume.used !== undefined && Boolean(volume.app ?? volume.pool);
const canMove: Counts = ({ platform, host }, read) =>
  host === undefined &&
  read('platform').some(({ id, shared }) => id === platform && shared) &&
  read('machine').filter((one) => one.platform === platform && one.host === undefined).length > 1;
const canGuard: Counts = ({ type, active }) =>
  active !== undefined && ['door', 'lock', 'alarm', 'water', 'smoke'].includes(type);
const isOuter: Counts = ({ host }) => host === undefined;
const isPrivate: Counts = ({ network }) => network === 'private';

export const shelf: Record<string, Shelved> = {
  needs: any(null, 'SML', { by: 'app', large: 12 }),
  cpu: any('machine', 'SM', { counts: has('cpu'), looks: { cores: has('cpu', 'perThread') } }),
  memory: any('machine', 'SM', { counts: has('memoryUsed', 'memorySize') }),
  internet: any('internet', 'SM', { looks: { traffic: has('download') } }),
  uptime: any('check', 'SML', { large: 8 }),
  jobs: any('job', 'SML', { counts: fromPlugins, large: 4 }),
  reboot: any('machine', 'SM', { counts: has('rebootAt') }),
  restarts: any('part', 'SM', { counts: ({ restarts }) => restarts > 0 }),
  logs: any('logError', 'SML', { large: 4 }),
  assistant: any(null, 'SML'),
  apps: any('app', 'ML', { large: 11 }),
  app: any('app', 'SM', { of: 'app', counts: isTold }),
  lights: any('light', 'ML', { large: 5 }),
  lamp: any('light', 'S', { of: 'light' }),
  vpn: any('vpn', 'SM'),
  tunnels: any('tunnel', 'ML', { large: 2 }),
  dns: any('adblock', 'SML'),
  threats: any('threat', 'SM'),
  'sign-ins': any('signIn', 'SM'),
  tailnet: any('device', 'SML', { counts: isPrivate, large: 7 }),
  automations: any('workflow', 'SML', { large: 4 }),
  agents: any('agent', 'SML', { large: 3 }),
  posts: any('post', 'SML', { large: 4 }),
  queue: any('download', 'SML', { passes: true, large: 4 }),
  missing: any('missing', 'SML', { large: 4 }),
  streams: any('stream', 'SML', { passes: true, large: 3 }),
  requests: any('request', 'SM', { passes: true }),
  coming: any('release', 'SML', { large: 4 }),
  room: any('download', 'SM', {
    by: 'folder',
    counts: ({ type, volume }) => type === 'downloads' && volume !== undefined,
  }),
  visitors: any('site', 'SML', { counts: has('visitors') }),
  site: any('site', 'SM', { of: 'site' }),
  sites: any('site', 'L', { large: 2 }),
  countries: any('site', 'M', { counts: ({ countries }) => countries?.length > 0 }),
  pages: any('site', 'M', { counts: ({ pages }) => pages?.length > 0 }),
  public: any('route', 'SML', { counts: ({ reach }) => reach === 'public', large: 4 }),
  routes: any('route', 'SML', { large: 4 }),
  machine: any('machine', 'SM', { of: 'machine', counts: has('cpu') }),
  machines: any('machine', 'L', { counts: isOuter, large: 3 }),
  load: any('machine', 'L', { counts: isOuter, large: 2 }),
  failover: any('machine', 'ML', { counts: canMove }),
  pods: any('part', 'SM'),
  top: any('app', 'ML', { counts: has('memory'), least: 3, large: 6 }),
  temperature: any('machine', 'SM', { counts: has('temperature') }),
  ups: any('ups', 'SM'),
  power: any('powerMeter', 'SM', { counts: has('power') }),
  cost: any('powerMeter', 'SM', { counts: has('power') }),
  energy: any('powerMeter', 'L', { counts: has('power'), large: 1 }),
  grid: any('grid', 'SM'),
  storage: any('machine', 'SM', { counts: has('diskUsed', 'diskSize') }),
  nas: any('pool', 'SM'),
  growth: any('pool', 'M', { grows: true }),
  volume: any('volume', 'SM', { of: 'volume', counts: isFilled }),
  volumes: any('volume', 'ML', { counts: isFilled, large: 4 }),
  replicas: any('volume', 'SM', { counts: has('copies') }),
  disks: any('disk', 'ML', { large: 4 }),
  space: any('folder', 'SML', { large: 1 }),
  cleanup: any('unused', 'SML', { counts: ({ size }) => size > SMALLEST }),
  updates: any('update', 'SML', { passes: true }),
  changes: any('change', 'ML', { large: 4 }),
  sync: any('gitops', 'SM'),
  builds: any('build', 'SM'),
  activity: any('change', 'SM'),
  held: any('update', 'SM', { counts: ({ state }) => state === 'blocked' }),
  climate: any('sensor', 'ML', { counts: ({ type }) => type === 'temperature', large: 5 }),
  scenes: any('scene', 'ML', { large: 5 }),
  doors: any('sensor', 'SML', { counts: canGuard, large: 4 }),
  batteries: any('sensor', 'SM', { counts: has('battery') }),
  cameras: any('camera', 'SM'),
  todos: any('todo', 'SML', { counts: ({ type }) => type !== 'meal', large: 4 }),
  meals: any('todo', 'SM', { counts: ({ type }) => type === 'meal' }),
  printer: any('printer', 'SM', { of: 'printer' }),
  certificates: any('certificate', 'SML', { large: 4 }),
  devices: any('device', 'SML', { counts: (one, read) => !isPrivate(one, read), large: 7 }),
  ssd: any('disk', 'S', { of: 'disk', counts: has('lifeLeft') }),
  synced: any('syncFolder', 'SML', { large: 4 }),
  quotas: any('quota', 'M'),
  stats: any('stat', 'ML', { large: 5 }),
};
export const letters: Record<Size, string> = { '1x1': 'S', '2x1': 'M', '2x2': 'L' };
const byLetter: Record<string, Size> = { S: '1x1', M: '2x1', L: '2x2' };
export const sizesOfShelf = (kind: string): Size[] | undefined =>
  shelf[kind] && [...shelf[kind].sizes].map((letter) => byLetter[letter]!);
export const fitSize = (sizes: string, wanted: Size): Size => {
  if (sizes.includes(letters[wanted])) return wanted;
  const order: Size[] = ['2x1', '1x1', '2x2'];
  return order.find((size) => sizes.includes(letters[size])) ?? '2x1';
};
