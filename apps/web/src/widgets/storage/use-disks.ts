import { limits } from '@labstead/protocol';
import { lifeEnd } from '@labstead/sdk';
import { useMemo } from 'react';
import { DAY } from '../../format';
import { useItems, useSettings } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { byName, type Machine } from '../../live/lab';
import { useSeriesOf } from '../../live/series';
import { serverNow } from '../../live/time';
import { useById } from '../machines/lib';
import { pointsOf } from './use-volumes';

type Disk = ItemOf<'disk'>;
export interface Wearing {
  disk: Disk;
  machine?: Machine;
  name: string;
  detail?: string;
  life?: number;
  worn: boolean;
  bad: boolean;
  end?: string;
}
const WORN = 70;
const FAR_YEARS = 10;
const MOST = 80;
const PAST_DAYS = 365;
const types = { ssd: 'SSD', hdd: 'hard disk', card: 'memory card', usb: 'USB drive' } as const;
export const typeOf = (disk: Disk) => (disk.type ? types[disk.type] : 'disk');

export function useDisks() {
  const { items, state } = useItems('disk');
  const machines = useById('machine');
  const low = Math.max(WORN, useSettings().limits.diskLife ?? limits.diskLife);
  const wearing = items.filter((disk) => disk.lifeLeft !== undefined).slice(0, MOST);
  const series = useSeriesOf(
    wearing.map(({ id }) => ({ kind: 'disk', id, field: 'lifeLeft' })),
    PAST_DAYS * DAY,
    PAST_DAYS / 5 + 1,
  );
  return useMemo(() => {
    const at = new Map(wearing.map(({ id }, i) => [id, i]));
    const perMachine = Map.groupBy(items, ({ machine }) => machine);
    const year = new Date(serverNow()).getFullYear();
    const all = items.map((disk): Wearing => {
      const machine = machines.get(disk.machine ?? '');
      const alone = machine !== undefined && perMachine.get(disk.machine)?.length === 1;
      const left = lifeEnd(disk, pointsOf(series, series.values[at.get(disk.id) ?? -1] ?? []));
      const end = left === undefined ? undefined : new Date(serverNow() + Math.min(left, 80 * 365 * DAY)).getFullYear();
      return {
        disk,
        machine,
        name: alone ? machine.name : disk.name,
        detail: alone ? (disk.model ?? (disk.name === machine.name ? undefined : disk.name)) : machine?.name,
        life: disk.lifeLeft,
        worn: disk.lifeLeft !== undefined && disk.lifeLeft < low,
        bad: disk.state === 'failed' || disk.state === 'degraded',
        end: end === undefined ? undefined : end > year + FAR_YEARS ? `After ${year + FAR_YEARS}` : String(end),
      };
    });
    all.sort((a, b) => Number(b.bad) - Number(a.bad) || (a.life ?? 101) - (b.life ?? 101) || byName(a, b));
    return { state, all, wearing: all.filter(({ life }) => life !== undefined) };
  }, [items, machines, series, state, low]);
}
