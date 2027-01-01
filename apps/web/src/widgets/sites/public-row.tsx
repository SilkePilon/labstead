import { DAY, useFormat } from '../../format';
import { serverNow } from '../../live/time';
import { Chip, Task, type TaskProps } from '../../ui/act';
import { AppMark } from '../../ui/logo';
import { lowerFirst } from '../machines/words';
import { ActEach } from '../offers';
import type { Open, Route } from './use-public';

export const locks: Record<NonNullable<Route['protection']>, string> = {
  none: 'No sign-in',
  password: 'Password',
  twoFactor: 'Password and 2FA',
  single: 'Single sign-on',
};
const strength = ['none', 'password', 'twoFactor', 'single'] as const;
const weakest = ({ routes }: Open) => strength.find((lock) => routes.some(({ protection }) => protection === lock));
export const OpenMark = ({ one, size = 36, from }: { one: Open; size?: number; from?: string }) =>
  one.app || one.logo ? (
    <AppMark name={one.logo} label={one.name} size={size} from={from} />
  ) : (
    <Chip icon="globe" size={size} from={from} />
  );
export function OpenRow({
  one,
  closable,
  full,
  from,
  size,
  ...rest
}: { one: Open; closable: Route[]; full?: boolean; from?: string; size?: number } & Pick<TaskProps, 'go' | 'ref'>) {
  const format = useFormat();
  const lock = weakest(one);
  const days = one.usedAt === undefined ? 0 : Math.floor((serverNow() - one.usedAt) / DAY);
  const used =
    one.usedAt === undefined
      ? undefined
      : one.idle
        ? `Unused for ${format.plural(days, 'day')}`
        : `Last access ${format.past(one.usedAt)}`;
  const hosts = one.routes.flatMap(({ host }) => (host === one.name ? [] : host)).join(', ');
  return (
    <Task
      {...rest}
      lead={<OpenMark one={one} from={from} size={size} />}
      title={one.name}
      note={full ? [hosts, used && lowerFirst(used)].filter(Boolean).join(', ') : (used ?? hosts)}
      side={full && lock ? <span className={lock === 'none' ? 'warn-text' : undefined}>{locks[lock]}</span> : undefined}
      act={
        closable.length > 0 && (one.idle || full) ? (
          <ActEach id={one.id} action="makePrivate" on={closable} label="Make private" done="Private" sure />
        ) : undefined
      }
    />
  );
}
