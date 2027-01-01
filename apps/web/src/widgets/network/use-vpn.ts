import type { Trouble } from '../../dither/trouble';
import { useItems, useTasks } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';

import type { Source, Sources } from '../source';

export type Vpn = ItemOf<'vpn'>;
export type VpnState = 'up' | 'busy' | 'down' | 'off';
const states: Record<Vpn['state'], VpnState> = { running: 'up', starting: 'busy', stopped: 'off', down: 'down' };
const rank: Record<VpnState, number> = { down: 0, busy: 1, up: 2, off: 3 };
const moving: ReadonlySet<string> = new Set(['change', 'restart', 'start']);
export const troubles: Record<VpnState, Trouble> = { down: 'down', busy: 'busy', up: undefined, off: undefined };
export const vpnWords: Record<VpnState, string> = {
  up: 'Connected',
  busy: 'Connecting…',
  down: 'Down',
  off: 'Stopped',
};
export const markOfVpn = (vpn: Vpn, sources: Sources): Source | undefined =>
  vpn.logo
    ? { id: vpn.id, name: vpn.name, logo: vpn.logo }
    : vpn.app && !vpn.apps?.includes(vpn.app)
      ? sources.of(vpn)
      : undefined;
export function useVpns() {
  const { items, state } = useItems('vpn');
  const tasks = useTasks();
  const stateOf = (vpn: Vpn): VpnState =>
    tasks.some(
      ({ on, action, state: now }) =>
        on?.kind === 'vpn' && on.id === vpn.id && moving.has(action ?? '') && now === 'busy',
    )
      ? 'busy'
      : states[vpn.state];
  const list = [...items].sort((a, b) => rank[stateOf(a)] - rank[stateOf(b)] || a.name.localeCompare(b.name));
  return { list, state, stateOf };
}
