import type { PluginEntry } from '@labstead/protocol';
import { useEffect, useMemo, useState } from 'react';
import { faultOf } from '../live/call';
import { useList, useMay, useSettings } from '../live/hooks';
import { PluginCard } from '../plugins/Card';
import { Made } from '../plugins/Made';
import { Notices } from '../plugins/Notices';
import { Own } from '../plugins/Own';
import { enablePlugin, useCatalog, useDetected, useStates } from '../plugins/use-plugins';
import { needsKey, textOf } from '../plugins/words';
import { Locked } from '../settings/Locked';
import { keepPlace, pushView, type View } from '../state/ui';
import { Icon } from '../ui/icon';
import { Find, Tabs } from '../ui/tabs';
import { Frame } from './Sheet';

const parts = [
  { value: 'on', label: 'Enabled' },
  { value: 'more', label: 'Available' },
  { value: 'made', label: 'AI-generated' },
  { value: 'own', label: 'Custom' },
];
export default function Plugins(view: View) {
  if (useMay('plugins')) return <Shelves {...view} />;
  return (
    <Frame lead={<Icon name="puzzle" size={18} />} title="Plugins">
      <Locked>Plugins need the permission “Add plugins”.</Locked>
    </Frame>
  );
}
function Shelves({ tab }: View) {
  const catalog = useCatalog();
  const states = useStates();
  const connections = useList('connections');
  const detected = useDetected();
  const assistant = useSettings().assistant.on;
  const made = useList('made').length > 0;
  const [part, setPart] = useState(tab ?? 'on');
  const [find, setFind] = useState('');
  const [kept, setKept] = useState<string[]>([]);
  const [fault, setFault] = useState('');
  useEffect(() => keepPlace({ tab: part }));
  const q = find.trim().toLowerCase();
  const isOn = (id: string) => states.get(id)?.on ?? false;
  const shownPlugins = catalog.filter((plugin) => assistant || !plugin.assistant || isOn(plugin.id));
  const enabled = catalog.filter(({ id }) => isOn(id));
  const list = useMemo(() => {
    if (q) return shownPlugins.filter((plugin) => textOf(plugin).includes(q));
    if (part !== 'more') return enabled;
    return shownPlugins
      .filter(({ id }) => !isOn(id) || kept.includes(id))
      .sort((a, b) => Number(detected.has(b.id)) - Number(detected.has(a.id)));
  }, [q, part, catalog, states, kept, detected, assistant]);
  const noteOf = (id: string) => {
    if (!isOn(id)) return undefined;
    if (states.get(id)?.fault) return 'Stopped';
    const own = connections.filter(({ plugin }) => plugin === id);
    if (own.some(({ changed }) => changed)) return 'Certificate changed';
    if (own.some(({ state }) => state === 'connected' || state === 'connecting')) return undefined;
    if (own.some(({ state }) => state === 'refused')) return 'Key refused';
    if (own.some(({ state }) => state === 'failed')) return 'No connection';
    return own.length || needsKey(catalog.find((plugin) => plugin.id === id)!) ? 'Not connected' : undefined;
  };
  const add = (plugin: PluginEntry) => {
    setKept((now) => [...now, plugin.id]);
    setFault('');
    enablePlugin(plugin).then(
      (asks) => asks && pushView({ name: 'plugin', id: plugin.id, tab: 'set' }),
      (error) => setFault(faultOf(error)),
    );
  };
  return (
    <Frame
      lead={<Icon name="puzzle" size={18} />}
      title="Plugins"
      note={fault || `${enabled.length} enabled`}
      bar={
        <>
          <Tabs
            label="Filter"
            options={parts.filter(({ value }) => value !== 'made' || assistant || made)}
            value={q ? '' : part}
            onValueChange={(next) => {
              setPart(next);
              setFind('');
              setKept([]);
            }}
          />
          <Find label="Search plugins" value={find} onValueChange={setFind} note={list.length || '0'} />
        </>
      }
    >
      {!q && part === 'made' ? (
        <Made />
      ) : !q && part === 'own' ? (
        <Own />
      ) : (
        <>
          {part === 'on' && !q && <Notices />}
          <ul className="plugs in-sheet">
            {list.map((plugin, i) => (
              <PluginCard
                key={plugin.id}
                plugin={plugin}
                on={isOn(plugin.id)}
                index={Math.min(i, 30)}
                onOpen={() => pushView({ name: 'plugin', id: plugin.id })}
                note={noteOf(plugin.id)}
                onAdd={() => add(plugin)}
              />
            ))}
          </ul>
          {!list.length && (
            <p className="none">
              {q ? `No results for “${find}”` : part === 'more' ? 'All plugins enabled' : 'No plugins enabled'}
            </p>
          )}
        </>
      )}
    </Frame>
  );
}
