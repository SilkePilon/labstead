import { useEffect, useState } from 'react';
import { faultOf } from '../live/call';
import { useMay, useSettings } from '../live/hooks';
import { PluginMark } from '../plugins/Card';
import { Rights } from '../plugins/Rights';
import { PluginSettings } from '../plugins/Settings';
import { Shelf } from '../plugins/Shelf';
import { enablePlugin, turnPlugin, useCatalog, usePlugin, useStates } from '../plugins/use-plugins';
import { and } from '../plugins/words';
import { Locked } from '../settings/Locked';
import { keepPlace, type View } from '../state/ui';
import { Icon } from '../ui/icon';
import { Switch } from '../ui/light';
import { Tabs } from '../ui/tabs';
import { Frame } from './Sheet';

const parts = [
  { value: 'adds', label: 'Widgets' },
  { value: 'may', label: 'Permissions' },
  { value: 'set', label: 'Settings' },
];
export default function Plugin(view: View) {
  if (useMay('plugins')) return <Shown {...view} />;
  return (
    <Frame lead={<Icon name="puzzle" size={18} />} title="Plugins">
      <Locked>Plugins need the permission “Add plugins”.</Locked>
    </Frame>
  );
}
function Shown({ id, tab }: View) {
  const { plugin, state } = usePlugin(id);
  const catalog = useCatalog();
  const states = useStates();
  const ai = useSettings().assistant.on;
  const [part, setPart] = useState(parts.some(({ value }) => value === tab) ? tab! : 'adds');
  const [fault, setFault] = useState('');
  useEffect(() => keepPlace({ tab: part }));
  if (!plugin)
    return (
      <Frame lead={<Icon name="puzzle" size={18} />} title="Plugin">
        <p className="none">This plugin is not installed</p>
      </Frame>
    );
  const on = state?.on ?? false;
  const needs = catalog.find((one) => one.id === plugin.needs);
  const active = catalog.filter((one) => one.needs === plugin.id && states.get(one.id)?.on).map(({ name }) => name);
  const turn = (next: boolean) =>
    (next ? enablePlugin(plugin) : turnPlugin(plugin.id, false)).then(
      (asks) => {
        setFault('');
        if (asks) setPart('set');
      },
      (error) => setFault(faultOf(error)),
    );
  return (
    <Frame
      lead={<PluginMark plugin={plugin} size={42} />}
      title={plugin.name}
      note={
        fault || state?.fault ? (
          <span className="warn-text">{fault || state?.fault}</span>
        ) : (
          `${on ? 'Enabled' : 'Disabled'}, version ${plugin.version}`
        )
      }
      actions={
        <Switch checked={on} onCheckedChange={(next) => void turn(next)} aria-label={`${plugin.name} enabled`} />
      }
      bar={<Tabs label="Section" options={parts} value={part} onValueChange={setPart} />}
    >
      {plugin.standard && !on && (
        <div className="notice plug-asks">
          <p>{plugin.about}</p>
          <button type="button" className="act main" onClick={() => void turn(true)}>
            Turn on
          </button>
        </div>
      )}
      {part === 'adds' && <Shelf plugin={plugin} on={on} ai={ai} needs={needs} onFault={setFault} />}
      {part === 'may' && <Rights plugin={plugin} state={state} ai={ai} needs={needs} onFault={setFault} />}
      {part === 'set' && state && (
        <>
          <PluginSettings plugin={plugin} state={state} onShelf={() => setPart('adds')} onFault={setFault} />
          {on && active.length > 0 && <p className="note">Disabling this also disables {and.format(active)}.</p>}
        </>
      )}
    </Frame>
  );
}
