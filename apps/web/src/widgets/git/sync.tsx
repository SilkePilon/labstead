import { useEffect, useReducer, useState } from 'react';
import { Weave } from '../../dither/charts';
import { useFormat, useMinute } from '../../format';
import { serverNow } from '../../live/time';
import type { Cell, Level } from '../../ui/days';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Under } from '../parts';
import { SourceLogo, sourceOf } from './marks';
import { useCheck } from './use-check';
import { isBroken, isOff, type Synced, useSync } from './use-sync';

const RED = '#e05a65';
const AMBER = '#e5a95e';
const DAY = 86_400_000;
const fresh = (at: number | undefined): Level => {
  const days = at === undefined ? Number.POSITIVE_INFINITY : (serverNow() - at) / DAY;
  return days < 3 ? 4 : days < 7 ? 3 : days < 30 ? 2 : 1;
};
const SWEEP = 1500;
export default function Sync({ size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { list: urgent, state, off, broken, checkedAt, changedAt } = useSync();
  const small = size === '1x1';
  const lines = small ? 3 : 2;
  const list = [...urgent].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
  const perRow = Math.max(small ? 6 : 10, Math.ceil(list.length / lines));
  const [over, setOver] = useState<[number, number] | null>(null);
  const { check, since, able, label, fault, failed } = useCheck(urgent);
  const [, beat] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (since === null) return;
    const timer = setInterval(beat, 90);
    return () => clearInterval(timer);
  }, [since]);
  const sweep = since === null ? 0 : (((performance.now() - since) % SWEEP) / SWEEP) * (perRow + 2);
  const named = over && list[over[0] * perRow + over[1]];
  const cells = Array.from({ length: Math.ceil(list.length / perRow) || 1 }, (_, r) =>
    Array.from({ length: perRow }, (_, c): Cell | null => {
      const one = list[r * perRow + c];
      if (!one) return null;
      if (since !== null) return { level: c < sweep - 1 ? 3 : c < sweep + 1 ? 4 : 1 };
      if (isBroken(one)) return { level: 4, tone: RED };
      if (isOff(one) || one.health === 'degraded') return { level: 4, tone: AMBER };
      return { level: fresh(changedAt(one)) };
    }),
  );
  const wordOf = (one: Synced) => {
    if (isBroken(one)) return 'failed';
    if (isOff(one)) return 'out of sync';
    if (one.health === 'degraded') return 'degraded';
    const at = changedAt(one);
    return at ? format.past(at) : 'no recent change';
  };
  const source = sourceOf(urgent[0]);
  const title = source?.logo ? source.name : 'GitOps status';
  if (!list.length)
    return (
      <Face icon="sync" title="GitOps status">
        {state !== 'loading' && <Empty>No GitOps apps found</Empty>}
      </Face>
    );
  const trouble = broken.length ? `${broken.length} failed` : off.length ? `${off.length} out of sync` : undefined;
  return (
    <Face
      icon={<SourceLogo item={urgent[0]} icon="sync" />}
      title={title}
      aside={
        small ? undefined : since !== null ? (
          'Checking…'
        ) : named ? (
          `${named.name}, ${wordOf(named)}`
        ) : fault ? (
          <span className="bad" title={fault}>
            {failed}
          </span>
        ) : trouble ? (
          <span className={broken.length ? 'bad' : 'warn'}>{trouble}</span>
        ) : checkedAt ? (
          `${format.age(checkedAt)} ago`
        ) : undefined
      }
      className="app-face"
    >
      <Big value={list.length} unit="apps" />
      {small && <Under tone={broken.length ? 'bad' : trouble ? 'warn' : undefined}>{trouble ?? 'synced'}</Under>}
      {!small && able && (
        <button
          type="button"
          className="mini-button"
          disabled={since !== null}
          title={fault}
          onClick={(event) => {
            event.stopPropagation();
            void check();
          }}
        >
          {label}
        </button>
      )}
      <Weave rows={cells} hover={over} onHover={setOver} className={small ? 'days short' : 'sync-cells'} />
    </Face>
  );
}
