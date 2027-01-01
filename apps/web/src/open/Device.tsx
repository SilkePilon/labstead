import { useMemo } from 'react';
import { HoldToConfirm } from '../components/arc/hold-to-confirm/hold-to-confirm';
import { LiveGraph } from '../dither/charts';
import { Link } from '../dither/wire';
import { useFormat, useMinute } from '../format';
import { useAction, useWork } from '../live/action';
import { useLiveField } from '../live/feed';
import { useItem, useItems } from '../live/hooks';
import { closeView, popView, useUi, type View } from '../state/ui';
import { ActionAct } from '../ui/act';
import { type Device, DeviceMark, lookOf } from '../ui/device';
import { Icon } from '../ui/icon';
import { Switch } from '../ui/light';
import { AppMark } from '../ui/logo';
import { useOffers } from '../widgets/machines/lib';
import { isPrivate } from '../widgets/network/devices';
import { runOn } from '../widgets/offers';
import { speedOf } from '../widgets/short';
import { finished } from './ask';
import { wayOf } from './Network';
import { Frame } from './Sheet';

const FLOOR = 60_000;
const AFTER = 700;
function Apps({ device, may, off }: { device: Device; may: boolean; off: boolean }) {
  const apps = useItems('app').items;
  const routes = useItems('route').items;
  const allowed = device.apps ?? [];
  const list = useMemo(() => {
    const inside = new Set([...routes.flatMap(({ app, reach }) => (app && reach !== 'public' ? app : [])), ...allowed]);
    return apps.filter(({ id }) => inside.has(id)).sort((a, b) => a.name.localeCompare(b.name));
  }, [apps, routes, allowed.join()]);
  if (!list.length) return null;
  return (
    <>
      <h3 className="sub">
        Access to{' '}
        <span className="tab">
          {list.filter(({ id }) => allowed.includes(id)).length} of {list.length} apps
        </span>
      </h3>
      <ul className={`reach${off ? ' muted' : ''}`}>
        {list.map((app) => (
          <Access key={app.id} device={device} app={app} allowed={allowed} disabled={!may || off} />
        ))}
      </ul>
    </>
  );
}
function Access({
  device,
  app,
  allowed,
  disabled,
}: {
  device: Device;
  app: { id: string; name: string; logo?: string };
  allowed: readonly string[];
  disabled: boolean;
}) {
  const on = allowed.includes(app.id);
  const work = useWork(`setApps device/${device.id} ${app.id}`, () =>
    runOn('setApps', device, { apps: on ? allowed.filter((id) => id !== app.id) : [...allowed, app.id] }),
  );
  const busy = work.phase === 'asking' || work.phase === 'busy' || work.phase === 'approval';
  return (
    <li title={work.fault}>
      <label>
        <AppMark name={app.logo} label={app.name} size={34} />
        <b className="cut">{app.name}</b>
        <Switch
          checked={busy ? !on : on}
          disabled={disabled || busy}
          onCheckedChange={work.run}
          aria-label={app.name}
        />
      </label>
    </li>
  );
}
function Found({ device }: { device: Device }) {
  const format = useFormat();
  useMinute();
  const deep = useUi(({ open }) => (open?.trail.length ?? 0) > 1);
  const offers = useOffers(device);
  const { feed, now } = useLiveField('device', device.id, 'download', device.download, FLOOR);
  const blocked = device.state === 'blocked';
  const off = device.state === 'offline';
  const cut = blocked || off;
  const turn = offers.get(blocked ? 'unblock' : 'block');
  const block = useAction(blocked ? 'unblock' : 'block', device);
  const turning = block.phase === 'asking' || block.phase === 'busy' || block.phase === 'approval';
  const remove = offers.get('remove');
  const main = off ? offers.get('wake') : offers.get('reconnect');
  const look = cut ? 'off' : lookOf(device) === 'busy' ? 'busy' : 'on';
  const seen = device.lastSeenAt === undefined ? undefined : format.since(device.lastSeenAt);
  const way = wayOf(device);
  const [down, unit] = speedOf(format, now ?? 0);
  const [up, upUnit] = speedOf(format, device.upload ?? 0);
  const facts: [string, string | undefined][] = [
    ['System', device.os],
    ['Maker', device.maker],
    ['User', device.owner],
    ['Added', device.addedAt === undefined ? undefined : format.date(device.addedAt)],
    ['Version', device.version],
    ['Key expires', device.expiresAt === undefined ? undefined : format.date(device.expiresAt)],
    ['Exit node', device.exitNode ? 'Yes' : undefined],
    ['Routes', device.routes?.join(', ') || undefined],
    ['Tags', device.tags?.join(', ') || undefined],
    ['Shares', device.shares?.join(', ') || undefined],
    ['IP address', device.ips?.join(', ') || undefined],
    ['Host name', device.hostnames?.join(', ') || undefined],
    ['Signal', device.signal === undefined ? undefined : format.percent(device.signal)],
    ['DNS queries', device.queries === undefined ? undefined : format.count(device.queries)],
  ];
  return (
    <Frame
      lead={<DeviceMark device={device} size={42} />}
      title={device.name}
      note={blocked ? 'Blocked' : off ? (seen ? `Offline since ${seen}` : 'Offline') : 'Online'}
      actions={main && !blocked && <ActionAct key={main.id} action={main} on={device} />}
      foot={
        (turn || remove) && (
          <>
            {turn && (
              <label className="line compact" title={block.fault}>
                <Switch
                  checked={turning ? blocked : !blocked}
                  disabled={turning}
                  onCheckedChange={block.run}
                  aria-label="Network access"
                />
                <b>Network access</b>
              </label>
            )}
            <span className="grow" />
            {remove && (
              <HoldToConfirm
                label="Hold to remove"
                confirmedLabel="Removing…"
                icon={<Icon name="trash" />}
                onConfirm={async () => {
                  const task = await runOn('remove', device);
                  await finished(task.id);
                  setTimeout(deep ? popView : closeView, AFTER);
                }}
              />
            )}
          </>
        )
      }
    >
      <div className={`path${cut ? ' cut-off' : ''}`}>
        <div className="path-end">
          <DeviceMark device={device} size={60} />
          <b className="cut">{device.name}</b>
        </div>
        <div className="path-mid">
          <p className="tab">
            {cut ? (
              blocked ? (
                'Blocked'
              ) : (
                'Offline'
              )
            ) : device.latency === undefined ? (
              'Connected'
            ) : (
              <>
                {Math.round(device.latency)}
                <small>ms</small>
              </>
            )}
          </p>
          <div className="path-line">
            <Link state={look} />
            {device.connection === 'relayed' && (
              <>
                <span className="app-card">
                  <Icon name="globe" size={17} />
                </span>
                <Link state={look} />
              </>
            )}
          </div>
          <span>
            {blocked
              ? 'Access is disabled'
              : off
                ? seen && `Last seen ${seen}`
                : device.through
                  ? `${device.connection === 'relayed' ? 'Via' : 'Direct via'} ${device.through}`
                  : way}
          </span>
        </div>
        <div className="path-end">
          <span className="app-card">
            <Icon name={isPrivate(device) ? 'server' : 'router'} size={28} />
          </span>
          <b>{isPrivate(device) ? 'Homelab' : 'Home network'}</b>
        </div>
      </div>
      {!cut && device.download !== undefined && (
        <div className="traffic">
          <p className="tab">
            <b>{down}</b> {unit} download
          </p>
          {device.upload !== undefined && (
            <p className="tab">
              <b>{up}</b> {upUnit} upload
            </p>
          )}
          <LiveGraph feed={feed} className="traffic-graph" />
        </div>
      )}
      <dl className="facts">
        {facts
          .filter(([, value]) => value !== undefined)
          .map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd className="cut">{value}</dd>
            </div>
          ))}
      </dl>
      {device.apps && <Apps device={device} may={offers.has('setApps')} off={cut} />}
    </Frame>
  );
}
export default function DeviceView({ id }: View) {
  const { item, state } = useItem('device', id);
  if (item) return <Found key={item.id} device={item} />;
  return (
    <Frame loading={state === 'loading'} lead={<Icon name="laptop" size={18} />} title="Device">
      <p className="none">{state === 'loading' ? 'Loading…' : 'Device not found'}</p>
    </Frame>
  );
}
