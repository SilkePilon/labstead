import type { PluginEntry } from '@labstead/protocol';
import type { Finds, Item, Plugin, Via } from '@labstead/sdk';
import { fitsImage } from './images.ts';

export interface Rules {
  entry: PluginEntry;
  plugin: Plugin;
  finds: Finds[];
}
export type App = Item & {
  image?: string;
  version?: string;
  chart?: string;
  addresses?: string[];
  hosts?: string[];
  machines?: string[];
  platform?: string;
  origin?: string;
  state?: string;
  repo?: string;
  repoPath?: string;
  chartSource?: string;
};
export type Part = Item & {
  image?: string;
  type?: 'container' | 'pod';
  state?: string;
  ports?: { inside: number; outside?: number; protocol?: 'tcp' | 'udp' }[];
  networks?: string[];
  platform?: string;
};
export interface Match {
  rules: Rules;
  find: Finds;
  app: App;
  part?: Part;
}

export const findsOf = (plugin: Plugin): Finds[] =>
  plugin.finds === undefined ? [] : Array.isArray(plugin.finds) ? plugin.finds : [plugin.finds];

export const viaOf = ({ plugin }: Rules): Via => plugin.connect?.via ?? 'http';

const chartName = (chart: string) => chart.toLowerCase().split('/').at(-1)!;

export function matchApp(app: App, parts: Part[], all: Rules[]): Match[] {
  return all.flatMap((rules) => {
    for (const find of rules.finds) {
      const images = find.images ?? [];
      const part = parts.find(({ image }) => images.some((wanted) => fitsImage(image, wanted)));
      if (part || images.some((wanted) => fitsImage(app.image, wanted)))
        return [{ rules, find, app, ...(part ? { part } : parts[0] ? { part: parts[0] } : {}) }];
      if (app.chart && find.charts?.some((chart) => chartName(chart) === chartName(app.chart!)))
        return [{ rules, find, app, ...(parts[0] ? { part: parts[0] } : {}) }];
    }
    return [];
  });
}
