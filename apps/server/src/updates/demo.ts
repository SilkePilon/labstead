import { createHash } from 'node:crypto';
import type { Past } from '@labstead/protocol';
import type { Core } from '../core.ts';
import { stepsOf } from './install/run.ts';

const MINUTE = 60_000;
const moments = [0, 30_000, 70_000, MINUTE * 2];

interface Change {
  id: string;
  at: number;
  type?: string;
  app?: string;
  automatic?: boolean;
  before?: string;
  after?: string;
  commit?: string;
}

export const demoPast = ({ items }: Pick<Core, 'items'>, before: number, limit: number): Past[] =>
  (items.all('change') as unknown as Change[])
    .flatMap(({ id, at, type, app: appId, automatic, before: installed, after: available, commit }): Past[] => {
      const app = appId === undefined ? undefined : items.one('app', appId);
      const endedAt = at + moments.at(-1)!;
      if (type !== 'update' || !automatic || !app || !installed || !available || endedAt >= before) return [];
      return [
        {
          id,
          target: { kind: 'app', id: app.id, name: app.name, ...(app.logo && { logo: app.logo }) },
          type: 'app',
          installed,
          available,
          startedAt: at,
          endedAt,
          automatic: true,
          state: 'installed',
          downtime: 9000,
          steps: stepsOf(commit ? 'git' : 'direct').map((step, index) => ({
            ...step,
            state: 'done',
            at: at + moments[index]!,
          })),
          files: [],
          effect: {},
          undo: false,
        },
      ];
    })
    .sort((a, b) => b.endedAt - a.endedAt)
    .slice(0, limit);

const shortId = (text: string) => createHash('sha256').update(text).digest('hex');
export const demoLines = ({
  target,
  available,
  steps,
  endedAt,
}: Past): { time: number; part: string; text: string }[] => {
  const id = target.id;
  const said: Partial<Record<(typeof steps)[number]['id'], string[]>> = {
    write: steps.some((step) => step.id === 'sync')
      ? [`Committed ${shortId(`${id} ${available}`).slice(0, 8)} to alex/homelab, branch main`]
      : [`Changed /srv/stacks/${id}/compose.yaml`],
    sync: [`${id} synced ${shortId(`${id} ${available}`).slice(0, 8)}`],
    install: [
      `${available}: Pulling from ${id}/${id}`,
      `${shortId(id).slice(0, 12)}: Already exists`,
      `${shortId(`${id} ${available} 1`).slice(0, 12)}: Pull complete (48.2 MB)`,
      `${shortId(`${id} ${available} 2`).slice(0, 12)}: Pull complete (6.1 MB)`,
      `Digest: sha256:${shortId(`${id} ${available} 3`)}`,
    ],
    start: [
      `Container ${id} Recreated`,
      `Container ${id} Started`,
      `${id}  | Starting ${target.name} ${available}`,
      `${id}  | Configuration loaded`,
    ],
    verify: ['No new errors within 30 min'],
  };
  return steps.flatMap((step) =>
    (said[step.id] ?? []).map((text) => ({ time: step.at ?? endedAt, part: step.name, text })),
  );
};
