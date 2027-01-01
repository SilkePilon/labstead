import { TroubleDither } from '../../dither/trouble';
import { Link } from '../../dither/wire';
import { useFormat } from '../../format';
import { ActionAct } from '../../ui/act';
import { Icon, type IconName } from '../../ui/icon';
import type { FaceProps } from '../kit';
import { useOffers } from '../machines/lib';
import { Big, Empty, Under } from '../parts';
import { SourceFace, useSources } from '../source';
import { markOfVpn, troubles, useVpns, type VpnState, vpnWords } from './use-vpn';

function Tunnel({ state, size = 34 }: { state: VpnState; size?: number }) {
  const end = (icon: IconName, far: boolean) => (
    <span className="app-card" style={{ width: size }}>
      {far && <TroubleDither state={troubles[state]} />}
      <Icon name={icon} size={Math.round(size * 0.5)} />
    </span>
  );
  return (
    <div className="tunnel">
      {end('home', false)}
      <Link state={state === 'up' ? 'busy' : state === 'busy' ? 'on' : 'off'} />
      {end('shield', true)}
    </div>
  );
}
const LONG = 11;
export default function VpnCard({ size, source }: FaceProps) {
  const format = useFormat();
  const { list, state: read, stateOf } = useVpns();
  const vpn = source === undefined ? list[0] : list.find(({ id }) => id === source);
  const sources = useSources(list);
  const offers = useOffers(vpn);
  if (!vpn)
    return (
      <SourceFace icon="shield" title="VPN">
        {read !== 'loading' && <Empty>No VPN found</Empty>}
      </SourceFace>
    );
  const state = stateOf(vpn);
  const only = markOfVpn(vpn, sources);
  const title = list.length > 1 ? vpn.name : 'VPN';
  const since = vpn.since === undefined ? undefined : `Since ${format.since(vpn.since)}`;
  const place = vpn.server ?? vpn.country ?? vpn.provider ?? 'Connected';
  if (size === '1x1')
    return (
      <SourceFace icon="shield" title={title} only={only}>
        {state === 'up' ? (
          vpn.latency === undefined ? (
            <Big value="Up" size={36} />
          ) : (
            <Big value={Math.round(vpn.latency)} unit="ms" />
          )
        ) : (
          <Big value={state === 'busy' ? 'Starting…' : vpnWords[state]} size={state === 'down' ? 36 : 26} />
        )}
        <Under>{state === 'up' ? place : state === 'busy' ? 'Connecting…' : (since ?? vpn.problem)}</Under>
        <Tunnel state={state} size={30} />
      </SourceFace>
    );
  const act =
    state === 'up'
      ? (vpn.servers?.length ?? 2) > 1 && offers.get('change')
      : state === 'off'
        ? offers.get('start')
        : offers.get('restart');
  const word = state === 'up' ? place : state === 'busy' ? 'Starting…' : vpnWords[state];
  return (
    <SourceFace
      icon="shield"
      title={title}
      only={only}
      aside={state === 'busy' ? 'Connecting…' : state !== 'up' ? since : vpn.port && `Port ${vpn.port} open`}
    >
      <Big value={word} size={word.length > LONG ? 24 : 34} />
      {act && (
        <div className="corner-act">
          <ActionAct key={act.id} action={{ ...act, confirm: undefined }} on={vpn} main={state === 'down'} />
        </div>
      )}
      <Tunnel state={state} />
    </SourceFace>
  );
}
