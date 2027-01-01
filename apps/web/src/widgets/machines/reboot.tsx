import { useFormat, useMinute } from '../../format';
import { useItems } from '../../live/hooks';
import { openView } from '../../state/ui';
import { Go } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot, Under } from '../parts';
import { useImpact } from './use-failover';

const MINUTE_LATE = 10 * 60_000;
export default function Reboot({ id, size }: FaceProps) {
  const format = useFormat();
  useMinute();
  const { items, state } = useItems('machine');
  const planned = items
    .filter((one) => one.rebootAt !== undefined && one.rebootAt > Date.now() - MINUTE_LATE)
    .sort((a, b) => a.rebootAt! - b.rebootAt!);
  const waiting = items.filter((one) => one.rebootNeeded && one.state === 'online');
  const next = planned[0] ?? waiting[0];
  const { apps } = useImpact(next?.id);
  const small = size === '1x1';
  if (!next)
    return (
      <Face icon="restart" title="Next reboot">
        {state !== 'loading' && <Empty>No reboot required</Empty>}
      </Face>
    );
  const fixed = next.rebootAt !== undefined && planned.length > 0;
  const reason = next.rebootReason;
  const effect = apps.length ? `${format.plural(apps.length, 'app')} offline meanwhile` : 'No apps affected';
  if (!fixed)
    return (
      <Face icon="restart" title="Reboot required" aside={small || waiting.length < 2 ? undefined : next.name}>
        <Big value={waiting.length} unit={waiting.length === 1 ? 'machine' : 'machines'} />
        <Under>{small ? next.name : [reason, next.name].filter(Boolean).join(' on ')}</Under>
        {!small && (
          <div className="corner-act">
            <Go label="Review" run={() => openView({ name: 'machine', id: next.id }, id)} />
          </div>
        )}
        <Foot left={small ? (reason ?? 'Not planned') : effect} />
      </Face>
    );
  const day = format.daysFrom(next.rebootAt!);
  const due = format.due(next.rebootAt!);
  return (
    <Face
      icon="restart"
      title="Next reboot"
      aside={
        small
          ? undefined
          : day === 0 || day === 1
            ? due === 'Tonight'
              ? due
              : format.day(next.rebootAt!)
            : format.weekday(next.rebootAt!)
      }
    >
      <Big value={format.clock(next.rebootAt!)} size={small ? 32 : undefined} />
      <Under>{small ? next.name : [reason, next.name].filter(Boolean).join(' on ')}</Under>
      <Foot left={small ? (reason ?? format.day(next.rebootAt!)) : effect} />
    </Face>
  );
}
