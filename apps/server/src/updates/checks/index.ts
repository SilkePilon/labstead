import type { Grade, UpdateNeed } from '@labstead/protocol';
import { compatibility, condition, configuration, download, order, sessions } from './fit.ts';
import { fromPlugin } from './plugin.ts';
import {
  breaking,
  channel,
  database,
  knownIssues,
  permissions,
  retired,
  rollback,
  security,
  stability,
} from './safety.ts';
import type { Assessment, Check, Finding, Pending, Scene } from './types.ts';
import { writable } from './writable.ts';

export const firstChecks: Check[] = [
  writable,
  stability,
  compatibility,
  retired,
  order,
  database,
  breaking,
  configuration,
  security,
  condition,
  permissions,
  channel,
  sessions,
  knownIssues,
  fromPlugin,
  download,
];

const ranks: Record<Grade, number> = { ok: 0, look: 1, stop: 2 };
const needOrder: UpdateNeed[] = [
  'outage',
  'build',
  'git',
  'retired',
  'oneway',
  'data',
  'files',
  'breaking',
  'rights',
  'config',
  'sessions',
  'reboot',
  'security',
  'restart',
];

export const assess = (pending: Pending, scene: Scene, checks: readonly Check[] = firstChecks): Assessment => {
  const found: (Finding & { id: string; weight: number })[] = [];
  const add = (check: Check) => {
    const answer = check.run(pending, scene);
    for (const finding of answer ? [answer].flat() : []) found.push({ ...finding, id: check.id, weight: check.weight });
  };
  checks.forEach(add);
  add(rollback(found.some(({ oneway }) => oneway)));
  const grade = found.reduce<Grade>(
    (worst, { result = 'ok' }) => (ranks[result] > ranks[worst] ? result : worst),
    'ok',
  );
  const needs = new Set(found.flatMap((finding) => finding.needs ?? []));
  if (pending.type === 'app' || pending.type === 'chart') needs.add('restart');
  const top = found.filter(({ verdict, result }) => verdict && result === grade).sort((a, b) => b.weight - a.weight)[0];
  const tiles = found
    .filter(({ name, value }) => name && value)
    .filter((one, _, all) => {
      const same = all.filter(({ name }) => name === one.name);
      const best =
        same.find((other) => other.result === 'stop') ??
        same.find((other) => other.result === 'look') ??
        same.find((other) => other.note) ??
        same[0];
      return best === one;
    })
    .sort((a, b) => ranks[b.result ?? 'ok'] - ranks[a.result ?? 'ok'])
    .map(({ id, icon = 'check', name, value, note, result = 'ok' }, i) => ({
      id: `${id}-${i}`,
      icon,
      name: name!,
      value: value!,
      ...(note && { note }),
      result,
    }));
  const after = found.find((finding) => finding.after)?.after;
  const move = found.find((finding) => finding.move)?.move;
  return {
    grade,
    needs: needOrder.filter((need) => needs.has(need)),
    verdict: grade === 'ok' ? 'All checks passed' : (top?.verdict ?? 'Review required'),
    checks: tiles,
    ...(after && { after }),
    ...(move && { move }),
    undo:
      (!pending.reported || pending.reported.undo === true) &&
      !needs.has('oneway') &&
      !found.some(({ oneway }) => oneway),
  };
};
export type { Assessment, Check, Earlier, Finding, Pending, Scene } from './types.ts';
