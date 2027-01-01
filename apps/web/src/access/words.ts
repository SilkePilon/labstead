import type { Account } from '@labstead/protocol';
import type { Format } from '../format';
import { DAY, HOUR, MINUTE } from '../format';
import { serverNow } from '../live/time';
import { levels } from './abilities';

const logos: Record<string, string> = { claude: 'claude-ai', gemini: 'google-gemini', openai: 'openai-light' };
export const logoOf = ({ logo }: Account) => logo && (logos[logo] ?? logo);
const IDLE = 14 * DAY;
const ACTIVE = 5 * MINUTE;
export const isIdle = ({ seen }: Account) => seen !== null && serverNow() - seen > IDLE;
export const isActive = ({ seen }: Account) => seen !== null && serverNow() - seen < ACTIVE;
export function seenText(seen: number | null) {
  if (seen === null) return 'Never';
  const past = Math.max(0, serverNow() - seen);
  if (past < ACTIVE) return 'Now';
  if (past < HOUR) return `${Math.floor(past / MINUTE)} min ago`;
  if (past < DAY) return `${Math.round(past / HOUR)} h ago`;
  return past < 2 * DAY ? 'Yesterday' : `${Math.round(past / DAY)} days ago`;
}
export const onDay = (time: number, format: Format) =>
  format.daysFrom(time) === 0 ? 'today' : `on ${format.longDate(time)}`;
export const levelText = (account: Account, off: boolean) =>
  account.invited
    ? 'Invited'
    : off
      ? account.paused && account.kind !== 'assistant'
        ? 'Paused'
        : 'Off'
      : account.level === 'owner'
        ? 'Owner'
        : (levels[account.kind].find(({ id }) => id === account.level)?.name ?? account.level);
export const signsIn = (account: Account) => {
  if (account.kind === 'agent') return 'Connected over MCP';
  if (!account.invited)
    return account.via ? `Signs in with a ${account.via.toLowerCase()}` : 'Signs in with the sign-in provider';
  const left = account.invited.until - serverNow();
  if (left <= 0) return 'Invite expired';
  const hours = Math.ceil(left / HOUR);
  return `Invite expires in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
};
