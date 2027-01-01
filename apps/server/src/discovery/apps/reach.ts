import type { Finds, Via } from '@labstead/sdk';
import { firstOf } from '../work.ts';
import { type Spot, writeAddress } from './places.ts';
import { ask, fitsProbe, knock, listens, type Open } from './probe.ts';

export interface Reached {
  address: string;
  spot: Spot;
}

async function tryWeb(spot: Spot, find: Finds, signal: AbortSignal, open: Open | undefined): Promise<Reached | null> {
  const ways = spot.secure === null ? [false, true] : [spot.secure, !spot.secure];
  for (const secure of ways) {
    const address = writeAddress(spot, 'http', find.path, secure);
    const heard = await ask(find.probe ? writeAddress(spot, 'http', '', secure) + find.probe.path : address, {
      signal,
      open,
    });
    if (!heard) continue;
    if (find.probe ? fitsProbe(find.probe, heard) : heard.status < 500 && !/HTTPS server/.test(heard.text))
      return { address, spot };
  }
  return null;
}

export const reach = (spots: Spot[], find: Finds, via: Via, tunnel?: Open): Promise<Reached | null> =>
  firstOf(spots, async (spot, signal) => {
    const open = spot.way === 'tunnel' ? tunnel : undefined;
    if (spot.way === 'tunnel' && !open) return null;
    if (via === 'http') return tryWeb(spot, find, signal, open);
    if (via === 'snmp') return null;
    const answers = open
      ? await listens(open, spot.host, spot.port, signal)
      : (await knock(spot.host, spot.port, 1500, signal)) === 'open';
    return answers ? { address: writeAddress(spot, via), spot } : null;
  });
