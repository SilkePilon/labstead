import { warningTime } from '@labstead/sdk';
import { useMemo } from 'react';
import { DAY, useFormat } from '../../format';
import { useItems, useSettings } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { serverNow } from '../../live/time';
import { ActionAct, Chip, Task, type TaskProps } from '../../ui/act';
import { useOffers } from '../machines/lib';

export type Certificate = ItemOf<'certificate'>;
const SOON = 14;
export const daysLeft = ({ expiresAt }: Certificate) => Math.floor((expiresAt - serverNow()) / DAY);
export function useCertificates() {
  const limit = useSettings()?.limits.certificate ?? SOON;
  const { items, state } = useItems('certificate');
  const list = useMemo(() => [...items].sort((a, b) => a.expiresAt - b.expiresAt), [items]);
  const isSoon = ({ issuedAt, expiresAt }: Certificate) =>
    expiresAt - serverNow() < warningTime(limit * DAY, issuedAt, expiresAt);
  return { list, soon: list.filter(isSoon), isSoon, state };
}
export function CertificateRow({
  one,
  soon,
  from,
  size,
  full,
  ...rest
}: { one: Certificate; soon: boolean; from?: string; size?: number; full?: boolean } & Pick<TaskProps, 'go' | 'ref'>) {
  const format = useFormat();
  const renew = useOffers(one).get('renew');
  const left = daysLeft(one);
  const more = one.hosts.length - 1;
  const note = full
    ? [
        one.problem ?? one.issuer,
        one.problem || one.renews === undefined ? undefined : one.renews ? 'renews automatically' : 'manual renewal',
        more > 0 && format.plural(more, 'more host'),
      ]
    : soon && renew
      ? [left < 0 ? 'Expired' : `${format.plural(left, 'day')} left`]
      : [one.problem ?? format.longDate(one.expiresAt)];
  return (
    <Task
      {...rest}
      lead={<Chip icon="certificate" from={from} size={size} />}
      title={one.name}
      tone={left < 0 ? 'bad' : soon ? 'warn' : undefined}
      note={note.filter(Boolean).join(', ')}
      side={
        !full && soon && renew ? undefined : left < 0 ? 'Expired' : left === 0 ? 'Today' : format.plural(left, 'day')
      }
      act={renew && (full || soon) ? <ActionAct action={renew} on={one} /> : undefined}
    />
  );
}
