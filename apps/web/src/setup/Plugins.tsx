import type { PluginEntry } from '@labstead/protocol';
import { useEffect, useMemo, useState } from 'react';
import { faultOf } from '../live/call';
import { Pick } from '../plugins/Card';
import { turnPlugin, useCatalog, useDetected, useFound, useStates } from '../plugins/use-plugins';
import { textOf } from '../plugins/words';
import { useUi } from '../state/ui';
import type { IconName } from '../ui/icon';
import { LitIcon } from '../ui/lit';
import { Find } from '../ui/tabs';
import { useStandard } from './standard';
import { beforeNext, trip } from './trip';

const byUse = (a: PluginEntry, b: PluginEntry) => (b.popular ?? 0) - (a.popular ?? 0) || a.name.localeCompare(b.name);
const parts: { id: 'here' | 'more'; name: string; icon: IconName }[] = [
  { id: 'here', name: 'Detected', icon: 'server' },
  { id: 'more', name: 'Available', icon: 'puzzle' },
];
function useRows(count: number, across: number) {
  const [rows, setRows] = useState(1);
  useEffect(() => {
    if (rows * across >= count) return;
    const id = requestAnimationFrame(() => setRows(rows + 1));
    return () => cancelAnimationFrame(id);
  }, [rows, count, across]);
  return rows * across;
}
function usePicked() {
  const states = useStates();
  const found = useFound();
  useEffect(() => {
    const { picked } = trip.get();
    const fresh = [
      ...new Set(found.filter(({ state, helper }) => state === 'new' && !helper).map(({ plugin }) => plugin)),
    ].filter((id) => !picked.includes(id) && states.has(id));
    if (!fresh.length) return;
    trip.set({ picked: [...picked, ...fresh] });
    for (const id of fresh)
      if (!states.get(id)?.on) void turnPlugin(id, true).catch((error) => trip.set({ fault: faultOf(error) }));
  }, [found, states]);
}
export function Plugins() {
  const catalog = useCatalog();
  const states = useStates();
  const detected = useDetected();
  const cols = useUi((now) => now.cols);
  usePicked();
  const standard = useStandard();
  useEffect(() => beforeNext('plugins', standard.start));
  const all = useMemo(() => catalog.filter((plugin) => !plugin.assistant), [catalog]);
  const split = {
    here: [...standard.list, ...all.filter((plugin) => !plugin.standard && detected.has(plugin.id))],
    more: all.filter((plugin) => !plugin.standard && !detected.has(plugin.id)).sort(byUse),
  };
  const [part, setPart] = useState<'here' | 'more'>(split.here.length ? 'here' : 'more');
  const [find, setFind] = useState('');
  const q = find.trim().toLowerCase();
  const list = q ? all.filter((plugin) => textOf(plugin).includes(q)) : split[part];
  const spots = list.length + list.filter((plugin) => plugin.standard).length;
  const across = cols > 2 ? Math.min(cols, Math.max(4, spots)) : cols;
  const ready = useRows(list.length, across);
  const turn = (id: string, on: boolean) => {
    trip.set(({ picked }) => ({ fault: '', picked: picked.includes(id) ? picked : [...picked, id] }));
    turnPlugin(id, on).catch((error) => trip.set({ fault: faultOf(error) }));
  };
  return (
    <div className="picks" style={{ width: cols > 2 ? cols * 161 - 10 : undefined }}>
      <div className="picks-bar" role="group" aria-label="Filter">
        {parts.map(({ id, name, icon }) => {
          const on = !q && id === part;
          return (
            <button
              key={id}
              type="button"
              data-value={id}
              aria-pressed={on}
              onClick={() => {
                setPart(id);
                setFind('');
              }}
            >
              <LitIcon icon={icon} on={on} />
              {name}
              <span className="tab">{split[id].length}</span>
            </button>
          );
        })}
        <Find card label="Search plugins" value={find} onValueChange={setFind} note={list.length || '0'} />
      </div>
      <div
        key={q ? 'find' : part}
        className="plugs"
        style={{
          gridTemplateColumns: `repeat(${across}, minmax(0, ${cols > 2 ? '151px' : '1fr'}))`,
          justifyContent: 'center',
          minHeight: Math.ceil(spots / across) * 174 - 10,
        }}
      >
        {list.slice(0, ready).map((plugin, i) => {
          const on = plugin.standard ? standard.isOn(plugin.id) : (states.get(plugin.id)?.on ?? false);
          const pick = () => (plugin.standard ? standard.turn(plugin.id, !on) : turn(plugin.id, !on));
          return (
            <Pick key={plugin.id} plugin={plugin} on={on} onPick={pick} index={i % across} broad={plugin.standard} />
          );
        })}
        {!list.length && <p className="none">{q ? `No results for “${find}”` : 'No plugins detected'}</p>}
      </div>
    </div>
  );
}
