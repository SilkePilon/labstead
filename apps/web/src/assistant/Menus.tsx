import { useEffect, useRef } from 'react';
import { saveSettings, useCall, useList, useMay, useSettings } from '../live/hooks';
import { pluginOf } from '../live/kinds';
import { openView } from '../state/ui';
import { Drop } from '../ui/drop';
import { Icon, type IconName } from '../ui/icon';
import { Logo } from '../ui/logo';
import { choose, type Mode, strictest, talks } from './talks';

const ignore = () => {};
const modes: Record<Mode, [name: string, icon: IconName]> = {
  read: ['Read only', 'eye'],
  ask: ['Require approval', 'shield'],
  full: ['Full access', 'power'],
};
export const useMode = (): Mode => {
  const all = useSettings().assistant.mode;
  return strictest(
    talks.use((now) => now.mode),
    all,
  );
};
export function setMode(mode: Mode, may: boolean) {
  choose({ mode: may ? null : mode });
  if (may) void saveSettings({ assistant: { mode } }).catch(ignore);
}
export function ModeMenu() {
  const may = useMay('access');
  const all = useSettings().assistant.mode;
  const mode = useMode();
  const offered = (Object.keys(modes) as Mode[]).filter((id) => may || strictest(id, all) === id);
  return (
    <Drop
      label={modes[mode][0]}
      icon={<Icon name={modes[mode][1]} size={16} />}
      items={offered.map((id) => ({
        label: modes[id][0],
        icon: <Icon name={id === mode ? 'check' : modes[id][1]} />,
        onSelect: () => setMode(id, may),
      }))}
    />
  );
}

const short = (name: string, provider: string) =>
  name.startsWith(`${provider} `) ? name.slice(provider.length + 1) : name;
export function useModels() {
  const connections = useList('connections').filter(({ plugin }) => pluginOf(plugin)?.assistant);
  const key = connections.map(({ id, state }) => `${id}:${state}`).join();
  const { data, state, again } = useCall('assistant.models', {}, { fresh: 60_000 });
  const before = useRef(key);
  useEffect(() => {
    if (before.current !== key) void again();
    before.current = key;
  }, [key]);
  const own = talks.use((now) => now.model);
  const { model } = useSettings().assistant;
  const list = data ?? [];
  const find = (id: string | null) => list.find((one) => one.id === id);
  const current = find(own) ?? find(model) ?? list.find((one) => one.for === 'chat') ?? list[0];
  return { list, current, state };
}
const MOST = 12;
export function ModelMenu() {
  const { list, current, state } = useModels();
  const may = useMay('plugins');
  const connect = () => openView({ name: 'plugins', tab: 'more' });
  if (state === 'loading' || (!current && !may)) return null;
  if (!current)
    return (
      <button type="button" onClick={connect}>
        <Icon name="plus" size={16} /> Connect a model
      </button>
    );
  const shown = [current, ...list.filter((one) => one !== current)].slice(0, MOST);
  const mark = (logo: string | undefined, name: string) =>
    logo ? <Logo name={logo} label={name} size={16} /> : <Icon name="link" size={15} />;
  return (
    <Drop
      label={short(current.name, current.provider)}
      icon={mark(current.logo, current.provider)}
      items={[
        ...shown.map((one) => ({
          label: one.name,
          icon: one === current ? <Icon name="check" /> : mark(one.logo, one.provider),
          onSelect: () => choose({ model: one.id }),
        })),
        ...(may
          ? [{ label: 'Add provider', icon: <Icon name="plus" />, separatorBefore: true, onSelect: connect }]
          : []),
      ]}
    />
  );
}
