import type { Draft, threat } from '@labstead/sdk';
import type { Alert, Decision } from './api.ts';
import { reasonOf } from './reasons.ts';

const MINUTE = 60_000;
const units: Record<string, number> = { h: 60 * MINUTE, m: MINUTE, s: 1000 };
const types = { ip: 'address', range: 'range', country: 'country', as: 'network', username: 'user' } as const;
const places = ['target_fqdn', 'machine'];

export const lengthOf = (duration: string) =>
  (duration.startsWith('-') ? -1 : 1) *
  [...duration.matchAll(/(\d+(?:\.\d+)?)([hms])(?![a-z])/g)].reduce(
    (sum, [, count, unit]) => sum + Number(count) * units[unit!]!,
    0,
  );

export const idOf = ({ scope, value }: Pick<Decision, 'scope' | 'value'>) => `${scope}:${value}`;

const targetOf = ({ events }: Alert) => {
  const meta = events?.flatMap((event) => event.meta ?? []) ?? [];
  return places.flatMap((place) => meta.find(({ key }) => key === place)?.value || [])[0];
};

export function threatsOf(alerts: Alert[]): Draft<typeof threat>[] {
  const found = new Map<string, Draft<typeof threat>>();
  for (const alert of [...alerts].sort((a, b) => b.id - a.id)) {
    for (const decision of (alert.decisions ?? []).filter(({ simulated }) => !simulated)) {
      const left = lengthOf(decision.duration);
      if (left <= 0) continue;
      const id = idOf(decision);
      const since = Date.parse(alert.created_at);
      const until = Math.round((Date.now() + left) / MINUTE) * MINUTE;
      const known = found.get(id);
      if (known) {
        known.since = Math.min(known.since, since);
        known.until = Math.max(known.until!, until);
        known.attempts = Math.max(known.attempts!, alert.events_count);
        known.target ??= targetOf(alert);
        continue;
      }
      found.set(id, {
        id,
        name: decision.value,
        state: 'blocked',
        reason: reasonOf(alert.scenario),
        type: types[decision.scope.toLowerCase() as keyof typeof types] ?? 'other',
        country: alert.source.cn || undefined,
        network: alert.source.as_name || undefined,
        since,
        until,
        attempts: alert.events_count,
        target: targetOf(alert),
        guard: 'crowdsec',
      });
    }
  }
  return [...found.values()];
}
