import { type ReactNode, useMemo } from 'react';
import { useItems, useList } from '../live/hooks';
import { type AnyItem, type ItemOf, pluginOf } from '../live/kinds';
import { Chip } from '../ui/act';
import type { IconName } from '../ui/icon';
import { Logo } from '../ui/logo';
import { Face } from './parts';

export interface Source {
  id: string;
  name: string;
  logo?: string;
  plugin?: string;
  app?: boolean;
}
export interface Sources {
  of: (item: { from: AnyItem['from']; app?: string }) => Source | undefined;
  only?: Source;
  many: boolean;
}
export function useSources(items: readonly { from: AnyItem['from']; app?: string; id: string }[]): Sources {
  const apps = useItems('app').items;
  const connections = useList('connections');
  return useMemo(() => {
    const byId = new Map<string, ItemOf<'app'>>(apps.map((app) => [app.id, app]));
    const of: Sources['of'] = ({ app, from }) => {
      const own = app === undefined ? undefined : byId.get(app);
      const first = from[0];
      if (own) return { id: own.id, name: own.name, logo: own.logo, plugin: first?.plugin ?? '', app: true };
      const plugin = first && pluginOf(first.plugin);
      if (!plugin) return undefined;
      const connection = connections.find(({ id }) => id === first.connection);
      return {
        id: first.connection,
        name: connection?.name ?? plugin.name,
        logo: plugin.logo,
        plugin: first.plugin,
        app: false,
      };
    };
    const all = new Map(items.flatMap((item) => of(item) ?? []).map((source) => [source.id, source]));
    return { of, only: all.size === 1 ? [...all.values()][0] : undefined, many: all.size > 1 };
  }, [items, apps, connections]);
}

export function SourceFace({
  icon,
  only,
  className,
  ...rest
}: {
  icon: IconName;
  only?: Source;
  title: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const logo = only?.logo;
  return (
    <Face
      {...rest}
      icon={logo ? <Logo name={logo} label={only.name} size={18} /> : icon}
      className={`source-face ${logo ? 'app-face' : ''} ${className ?? ''}`}
    />
  );
}

export const Sourced = ({ source, children }: { source?: Source; children: ReactNode }) =>
  source ? (
    <span className="sourced" title={source.name}>
      {children}
      <span className="source">
        <Logo name={source.logo} label={source.name} size={13} />
      </span>
    </span>
  ) : (
    children
  );
export const SourceChip = ({
  source,
  ...rest
}: {
  source?: Source;
  icon: IconName;
  from?: string;
  size?: number;
  children?: ReactNode;
}) => (
  <Sourced source={source}>
    <Chip {...rest} />
  </Sourced>
);
