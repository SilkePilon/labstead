import { useMemo } from 'react';
import { run } from '../live/call';
import { useList } from '../live/hooks';
import { KeyCard } from '../plugins/KeyCard';
import { connectionOf, type Target } from '../plugins/target';
import { useCatalog, useFound } from '../plugins/use-plugins';
import { plural } from '../plugins/words';
import type { View } from '../state/ui';
import { Act } from '../ui/act';
import { Icon } from '../ui/icon';
import { AppMark } from '../ui/logo';
import { Frame } from './Sheet';

export default function Found({ id }: View) {
  const found = useFound();
  const catalog = useCatalog();
  const connections = useList('connections');
  const open = useMemo(
    () =>
      [...found]
        .sort((a, b) => Number(b.fresh) - Number(a.fresh))
        .flatMap((one): Target[] => {
          const plugin = catalog.find((entry) => entry.id === one.plugin);
          if (!plugin?.connect || one.state !== 'new' || (id && one.id !== id)) return [];
          return [
            { key: one.id, name: one.name, plugin, found: one, connection: connectionOf(one, plugin, connections) },
          ];
        }),
    [found, catalog, connections, id],
  );
  const ignored = id ? [] : found.filter(({ state }) => state === 'ignored');
  return (
    <Frame
      className={id ? 'found-one' : undefined}
      lead={<Icon name="puzzle" size={18} />}
      title={id ? 'New app' : 'New apps'}
      note={open.length ? (id ? 'Not connected' : `${plural(open.length, 'app')} found, not connected`) : undefined}
    >
      <ul className="keys">
        {open.map((target, i) => (
          <KeyCard
            key={target.key}
            target={target}
            index={i}
            extra={
              <Act
                id={`ignore ${target.key}`}
                label="Ignore"
                done="Ignored"
                start={() => run('discovery.ignore', { id: target.key, ignored: true })}
              />
            }
          />
        ))}
      </ul>
      {!open.length && <p className="none">{id ? 'Connected' : 'No new apps'}</p>}
      {ignored.length > 0 && (
        <ul className="ignored">
          {ignored.map((one) => (
            <li key={one.id}>
              <AppMark name={one.logo} label={one.name} size={30} />
              <span className="text">
                <b className="cut">{one.name}</b>
                <span>Ignored</span>
              </span>
              <Act
                id={`show ${one.id}`}
                label="Show again"
                start={() => run('discovery.ignore', { id: one.id, ignored: false })}
              />
            </li>
          ))}
        </ul>
      )}
    </Frame>
  );
}
