import { useState } from 'react';
import { Link } from '../dither/wire';
import { useFormat, useMinute } from '../format';
import type { AnyItem } from '../live/kinds';
import { keepPlace, type View } from '../state/ui';
import { ActionAct, Chip, Task, Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { AppMark, Logo } from '../ui/logo';
import { Tabs } from '../ui/tabs';
import { useById, useOffers } from '../widgets/machines/lib';
import { markOfVpn, useVpns, type Vpn, vpnWords } from '../widgets/network/use-vpn';
import { ActOn } from '../widgets/offers';
import { type Source, useSources } from '../widgets/source';
import { ActionButton } from './ask';
import { useMany } from './many';
import { Frame } from './Sheet';

function Servers({ vpn, up }: { vpn: Vpn; up: boolean }) {
  const format = useFormat();
  const change = useOffers(vpn).get('change');
  const servers = vpn.servers ?? [];
  const many = useMany(servers, 'servers', ({ name, country = '' }) => `${name} ${country}`);
  if (!servers.length) return null;
  return (
    <>
      <h3 className="sub">Servers</h3>
      {many.bar && <div className="bar-inside">{many.bar}</div>}
      <Tasks open className="slim">
        {many.list.map(({ id, name, country, latency, load }) => (
          <Task
            key={id}
            lead={<Chip icon="globe" size={30} />}
            title={name}
            note={country === name ? undefined : country}
            side={[latency !== undefined && format.duration(latency), load !== undefined && `${Math.round(load)}% load`]
              .filter(Boolean)
              .join(', ')}
            act={
              up && (name === vpn.server || id === vpn.server) ? (
                <span className="act still">Active</span>
              ) : (
                change && (
                  <ActOn action="change" on={vpn} input={{ server: id }} part={id} label="Switch" done={change.done} />
                )
              )
            }
          />
        ))}
      </Tasks>
      {many.end}
    </>
  );
}
function Found({ vpn, source, all, onPick }: { vpn: Vpn; source?: Source; all: Vpn[]; onPick: (id: string) => void }) {
  const format = useFormat();
  useMinute();
  const { stateOf } = useVpns();
  const offers = useOffers(vpn);
  const apps = useById('app');
  const state = stateOf(vpn);
  const up = state === 'up';
  const users = (vpn.apps ?? []).flatMap((id) => apps.get(id) ?? []);
  const first = users[0];
  const logo = source?.logo;
  const control = state === 'off' ? offers.get('start') : up ? undefined : offers.get('restart');
  const rest = ['change', 'restart', 'stop'].flatMap((id) => (id === control?.id ? [] : (offers.get(id) ?? [])));
  const facts: [string, string | undefined][] = [
    ['Provider', vpn.provider],
    ['Country', vpn.country],
    ['Public address', vpn.publicIp],
    ['Forwarded port', vpn.port === undefined ? undefined : String(vpn.port)],
    ['Kill switch', vpn.killSwitch === undefined ? undefined : vpn.killSwitch ? 'On' : 'Off'],
    ['Used by', users.map(({ name }) => name).join(', ') || undefined],
  ];
  const shown = facts.filter(([, value]) => value !== undefined);
  const since = vpn.since === undefined ? '' : ` since ${format.since(vpn.since)}`;
  return (
    <Frame
      lead={logo ? <Logo name={logo} label={vpn.name} size={24} /> : <Icon name="shield" size={18} />}
      title={all.length > 1 ? vpn.name : 'VPN'}
      note={
        state === 'down' ? (
          <span className="bad">Down{since}</span>
        ) : state === 'busy' ? (
          'Connecting…'
        ) : (
          `${vpnWords[state]}${since}`
        )
      }
      actions={control && <ActionAct key={control.id} action={{ ...control, confirm: undefined }} on={vpn} main />}
      bar={
        all.length > 1 && (
          <Tabs
            label="VPN"
            options={all.map(({ id, name }) => ({ value: id, label: name }))}
            value={vpn.id}
            onValueChange={onPick}
          />
        )
      }
      foot={
        rest.length > 0 &&
        rest.map((offer) =>
          offer.id === 'change' ? (
            <ActionAct key={offer.id} action={offer} on={vpn} />
          ) : (
            <ActionButton key={offer.id} action={offer} item={vpn as object as AnyItem} />
          ),
        )
      }
    >
      <div className={`path${up ? '' : ' cut-off'}`}>
        <div className="path-end">
          {first ? <AppMark name={first.logo} label={first.name} size={60} /> : <Chip icon="home" size={60} />}
          <b className="cut">{first?.name ?? 'Homelab'}</b>
        </div>
        <div className="path-mid">
          <p className="tab">
            {up ? (
              vpn.latency === undefined ? (
                'Connected'
              ) : (
                <>
                  {Math.round(vpn.latency)}
                  <small>ms</small>
                </>
              )
            ) : state === 'busy' ? (
              'Connecting…'
            ) : (
              'No connection'
            )}
          </p>
          <div className="path-line">
            <Link state={up ? 'busy' : state === 'busy' ? 'on' : 'off'} />
          </div>
          <span>
            {up
              ? vpn.port === undefined
                ? vpn.provider
                : `Port ${vpn.port} open`
              : vpn.killSwitch && 'Traffic blocked by kill switch'}
          </span>
        </div>
        <div className="path-end">
          <Chip icon="shield" size={60} />
          <b className="cut">{vpn.server ?? vpn.provider ?? 'Server'}</b>
        </div>
      </div>
      {vpn.problem && !up && (
        <div className="notice">
          <Icon name="alert" size={18} />
          <p>{vpn.problem}</p>
        </div>
      )}
      {shown.length > 0 && (
        <dl className="facts">
          {shown.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd className="cut">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      <Servers vpn={vpn} up={up} />
    </Frame>
  );
}
export default function VpnView({ id }: View) {
  const { list, state } = useVpns();
  const sources = useSources(list);
  const [picked, setPicked] = useState(id);
  const vpn = list.find((one) => one.id === picked) ?? list[0];
  if (vpn)
    return (
      <Found
        key={vpn.id}
        vpn={vpn}
        source={markOfVpn(vpn, sources)}
        all={[...list].sort((a, b) => a.name.localeCompare(b.name))}
        onPick={(next) => {
          setPicked(next);
          keepPlace({ id: next });
        }}
      />
    );
  return (
    <Frame loading={state === 'loading'} lead={<Icon name="shield" size={18} />} title="VPN">
      <p className="none">{state === 'loading' ? 'Loading…' : 'No VPN found'}</p>
    </Frame>
  );
}
