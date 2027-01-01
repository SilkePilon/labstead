import type { PluginEntry } from '@labstead/protocol';
import * as Popover from '@radix-ui/react-popover';
import { useMemo, useState } from 'react';
import { ModeMenu } from '../assistant/Menus';
import { faultOf, run } from '../live/call';
import { saveSettings, useList } from '../live/hooks';
import { KeyFields, MoreFields } from '../plugins/Fields';
import { KeyHelp } from '../plugins/Guide';
import { isUnplaced, type Target } from '../plugins/target';
import { useConnect } from '../plugins/use-connect';
import { useCatalog, useFound, useLinks } from '../plugins/use-plugins';
import { useSeek } from '../plugins/use-seek';
import { useUi } from '../state/ui';
import { Act } from '../ui/act';
import { Icon } from '../ui/icon';
import { Light, useGlow } from '../ui/light';
import { GREEN, LitIcon } from '../ui/lit';
import { Logo } from '../ui/logo';
import { turnRadio } from './Choose';
import { goTo, trip } from './trip';

const rising = (_: number, v: number) => 0.04 + 0.66 * v ** 3;
function Choice({ name, logo, on, onPick }: { name: string; logo?: string; on: boolean; onPick: () => void }) {
  const look = useGlow(rising);
  return (
    <button type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={onPick}>
      <span className="mind-mark">
        <Light on={on} look={look} />
        {logo ? <Logo name={logo} label={name} size={26} /> : <Icon name="link" size={20} />}
      </span>
      <span className="mind-name cut">{name}</span>
    </button>
  );
}

function Key({ plugin }: { plugin: PluginEntry }) {
  const links = useLinks(plugin.id);
  const found = useFound().find((one) => one.plugin === plugin.id && one.state !== 'ignored');
  const connection = links.find(({ state }) => state === 'connected') ?? links[0];
  const target = useMemo<Target>(
    () => ({ key: plugin.id, name: plugin.name, plugin, found, connection }),
    [plugin, found, connection],
  );
  useSeek(isUnplaced(target) ? [plugin.id] : []);
  const by = useConnect(target, () => void saveSettings({ assistant: { on: true } }).catch(() => {}));
  const wrong = by.fault || Object.values(by.faults)[0] || (!by.done && connection?.fault);
  return (
    <>
      {by.done && connection ? (
        <div className="mind-state">
          <LitIcon icon="check" on tone={GREEN} />
          <b className="cut">
            {plugin.name} connected{connection.about ? `, ${connection.about}` : ''}
          </b>
          <Act
            id={`disconnect ${connection.id}`}
            label="Disconnect"
            start={() => run('connections.remove', { id: connection.id })}
          />
        </div>
      ) : (
        <KeyFields by={by} name={plugin.name} />
      )}
      {wrong && (
        <p className="key-fault" role="alert">
          {wrong}
        </p>
      )}
      <div className="mind-foot">
        {by.done ? <span /> : <KeyHelp target={target} address={by.place} />}
        <ModeMenu />
      </div>
      {!by.done && by.more.length > 0 && (
        <div className="key-tools">
          <MoreFields by={by} name={plugin.name} />
        </div>
      )}
    </>
  );
}

const WIDE = 32;
const NARROW = 12;
const FEW = 8;
const byUse = (a: PluginEntry, b: PluginEntry) => (b.popular ?? 0) - (a.popular ?? 0) || a.name.localeCompare(b.name);
function More({ list, onPick }: { list: readonly PluginEntry[]; onPick: (id: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger>
        <span className="mind-mark">
          <Icon name="more" size={22} />
        </span>
        <span className="mind-name">{list.length} more</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="menu minds" sideOffset={10} collisionPadding={14} aria-label="More providers">
          {list.map(({ id, name, logo }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setOpen(false);
                onPick(id);
              }}
            >
              {logo ? <Logo name={logo} label={name} size={22} /> : <Icon name="link" size={18} />}
              <span className="cut">{name}</span>
            </button>
          ))}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function Assistant() {
  const catalog = useCatalog();
  const found = useFound();
  const links = useList('connections');
  const [picked, setPicked] = useState<string | null>(null);
  const here = (id: string) => links.some(({ plugin }) => plugin === id);
  const [near] = useState(() => {
    const rank = (id: string) => (here(id) ? 2 : found.some(({ plugin }) => plugin === id) ? 1 : 0);
    return new Map(catalog.map(({ id }) => [id, rank(id)]));
  });
  const nearer = (a: PluginEntry, b: PluginEntry) => (near.get(b.id) ?? 0) - (near.get(a.id) ?? 0);
  const providers = catalog
    .filter(({ assistant }) => assistant)
    .sort((a, b) => nearer(a, b) || Number(!a.logo) - Number(!b.logo) || byUse(a, b));
  const plugin = providers.find(({ id }) => id === picked) ?? providers[0];
  const places = useUi((now) => now.cols) > 2 ? WIDE : NARROW;
  const room = providers.length > places ? places - 1 : places;
  const first = providers.slice(0, room);
  const shown = !plugin || first.includes(plugin) ? first : [...first.slice(0, room - 1), plugin];
  const rest = providers.filter((one) => !shown.includes(one));
  const turn = (on: boolean) => saveSettings({ assistant: { on } });
  const pick = (id: string) => {
    setPicked(id);
    trip.set({ fault: '' });
    if (here(id)) turn(true).catch((error) => trip.set({ fault: faultOf(error) }));
  };
  return (
    <>
      <section className="card mind" data-many={providers.length > FEW || undefined}>
        <div className="mind-who" role="radiogroup" aria-label="Provider" onKeyDown={turnRadio}>
          {shown.map(({ id, name, logo }) => (
            <Choice key={id} name={name} logo={logo} on={id === plugin?.id} onPick={() => pick(id)} />
          ))}
          {rest.length > 0 && <More list={rest} onPick={pick} />}
        </div>
        <div className="mind-key">{plugin && <Key key={plugin.id} plugin={plugin} />}</div>
      </section>
      <button
        type="button"
        className="setup-quiet"
        onClick={() =>
          turn(false).then(
            () => goTo('pages'),
            (error) => trip.set({ fault: faultOf(error) }),
          )
        }
      >
        Continue without AI
      </button>
    </>
  );
}
