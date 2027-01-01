import { inside } from '../live/session';
import { entryOf } from '../live/topics';
import type { Size as RecipeSize } from '../state/boards';
import { isIcon } from '../ui/icon';
import { apps } from './apps';
import { general } from './general';
import { git } from './git';
import { home } from './home';
import { later, sizes, type Widget } from './kit';
import { machines } from './machines';
import { assistant } from './made';
import { media } from './media';
import { network } from './network';
import { sites } from './sites';
import { storage } from './storage';
import { work } from './work';

export const widgets: Widget[] = [
  ...general,
  ...apps,
  ...media,
  ...sites,
  ...machines,
  ...storage,
  ...network,
  ...home,
  ...work,
  ...git,
  ...assistant,
];
const byId = new Map(widgets.map((widget) => [widget.id, widget]));

export const recipeSizes: Record<string, RecipeSize> = { small: '1x1', medium: '2x1', large: '2x2' };
const Drawn = later(() => import('./made/face'));
const fromPlugins = new Map<string, Widget>();
function fromPlugin(kind: string): Widget | undefined {
  const old = fromPlugins.get(kind);
  if (old) return old;
  const [plugin, id] = kind.split(':');
  const entry = inside()?.catalog.find((one) => one.id === plugin);
  const recipe = entry?.widgets.find((one) => one.id === id);
  if (!entry || !recipe) return undefined;
  const own = entry.kinds.find((one) => one.id === recipe.reads);
  const made: Widget = {
    id: kind,
    name: recipe.title,
    what: recipe.what,
    icon: isIcon(own?.icon) ? own.icon : isIcon(entry.icon) ? entry.icon : 'puzzle',
    group: own?.group ?? 'General',
    sizes: recipe.shows.includes('list') ? sizes.ML : sizes.SM,
    shelf: recipeSizes[recipe.size],
    reads: [recipe.reads.split('.')[0]!],
    Face: Drawn,
    view: () => ({ name: 'list', id: recipe.reads.split('.')[0]! }),
  };
  fromPlugins.set(kind, made);
  return made;
}
const made: Widget = {
  id: 'made',
  name: 'AI-generated',
  what: 'Created from a prompt',
  icon: 'ai',
  group: 'AI-generated',
  sizes: sizes.SML,
  reads: [],
  Face: Drawn,
  view: (id) => ({ name: 'maker', id }),
};

export const pluginWidgets = (): Widget[] =>
  (inside()?.catalog ?? []).flatMap((plugin) =>
    plugin.widgets.flatMap((recipe) => fromPlugin(`${plugin.id}:${recipe.id}`) ?? []),
  );
export const widgetOf = (kind: string, source?: string): Widget | undefined =>
  kind === 'made'
    ? source && !entryOf('made', source)
      ? undefined
      : made
    : (byId.get(kind) ?? (kind.includes(':') ? fromPlugin(kind) : undefined));
