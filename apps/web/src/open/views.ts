import type { ComponentType } from 'react';
import { loadKinds } from '../live/kinds';
import type { View } from '../state/ui';
import { type Later, later } from '../ui/later';

export type ViewProps = View;
export interface ViewEntry {
  Body: Later<ViewProps>;
  path?: 'tab';
  sheet?: string;
}
const entry = (
  load: () => Promise<{ default: ComponentType<ViewProps> }>,
  more: Omit<ViewEntry, 'Body'> = {},
): ViewEntry => ({ Body: later(load), ...more });

export const views: Record<string, ViewEntry> = {
  search: entry(() => import('./Search')),
  needs: entry(() => import('./Needs')),
  settings: entry(() => import('./Settings'), { sheet: 'custom' }),
  access: entry(() => import('./Access')),
  account: entry(() => import('./Account')),
  log: entry(() => import('./Log')),
  alerts: entry(() => import('./Alerts'), { sheet: 'needs' }),
  metric: entry(() => import('./Metric')),
  machines: entry(() => import('./Machines')),
  machine: entry(() => import('./Machine')),
  nas: entry(() => import('./Nas'), { sheet: 'machine' }),
  internet: entry(() => import('./Internet')),
  jobs: entry(() => import('./Jobs')),
  restarts: entry(() => import('./Restarts')),
  top: entry(() => import('./Top')),
  failover: entry(() => import('./Failover')),
  power: entry(() => import('./Power'), { sheet: 'metric' }),
  grid: entry(() => import('./Grid')),
  disks: entry(() => import('./Disks')),
  volumes: entry(() => import('./Volumes')),
  cleanup: entry(() => import('./Cleanup')),
  space: entry(() => import('./Space')),
  queue: entry(() => import('./Queue')),
  missing: entry(() => import('./Missing')),
  requests: entry(() => import('./Requests')),
  streams: entry(() => import('./Streams')),
  coming: entry(() => import('./Coming')),
  lights: entry(() => import('./Lights')),
  light: entry(() => import('./Light')),
  sensors: entry(() => import('./Sensors')),
  sensor: entry(() => import('./Sensor')),
  cameras: entry(() => import('./Cameras')),
  printer: entry(() => import('./Printer')),
  todos: entry(() => import('./Todos')),
  vpn: entry(() => import('./Vpn')),
  adblock: entry(() => import('./Adblock')),
  network: entry(() => import('./Network')),
  device: entry(() => import('./Device')),
  certificates: entry(() => import('./Certificates')),
  visitors: entry(() => import('./Visitors')),
  sites: entry(() => import('./Sites')),
  site: entry(() => import('./Site')),
  public: entry(() => import('./Public')),
  tunnels: entry(() => import('./Tunnels')),
  threats: entry(() => import('./Threats')),
  'sign-ins': entry(() => import('./SignIns')),
  routes: entry(() => import('./Routes')),
  posts: entry(() => import('./Posts')),
  automations: entry(() => import('./Automations')),
  agents: entry(() => import('./Agents')),
  synced: entry(() => import('./Synced')),
  quotas: entry(() => import('./Quotas')),
  stats: entry(() => import('./Stats')),
  stat: entry(() => import('./Stat')),
  apps: entry(() => import('../apps/List')),
  app: entry(() => import('../apps/App')),
  variables: entry(() => import('../apps/Variables')),
  files: entry(() => import('../apps/Files')),
  terminal: entry(() => import('../apps/Terminal')),
  store: entry(() => import('../apps/Store')),
  uptime: entry(() => import('./Uptime')),
  updates: entry(() => import('./Updates')),
  changes: entry(() => import('./Changes')),
  pullRequest: entry(() => import('./PullRequest')),
  builds: entry(() => import('./Builds')),
  sync: entry(() => import('./Sync')),
  fix: entry(() => import('./Fix')),
  list: entry(() => import('./List')),
  plugins: entry(() => import('./Plugins')),
  plugin: entry(() => import('./Plugin')),
  found: entry(() => import('./Found')),
  import: entry(() => import('./Import')),
  maker: entry(() => import('../assistant/Maker')),
  assistant: entry(() => import('../assistant/Activity')),
  report: entry(() => import('../assistant/ReportView')),
};
const item = entry(() => import('./Item'), { sheet: 'item' });
export const viewOf = ({ name }: View): ViewEntry => (Object.hasOwn(views, name) ? views[name]! : item);
export const isView = (view: View) => Object.hasOwn(views, view.name) || Boolean(view.id);

export const loadView = (view: View) => Promise.all([viewOf(view).Body.load(), loadKinds()]).then(() => {});
export const isLoaded = (view: View) => viewOf(view).Body.ready();
const heavy: ReadonlySet<string> = new Set(['files', 'terminal', 'store']);
export const warmViews = () => {
  for (const [name, { Body }] of Object.entries(views)) if (!heavy.has(name)) void Body.load().catch(() => {});
  void item.Body.load().catch(() => {});
};
