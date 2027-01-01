import type { Issue, PendingChange, TalkPart, Task, UpdateFile, UpdateStep, Waiting } from '@labstead/protocol';
import { useMemo } from 'react';
import { HOUR } from '../../format';
import { useCall, useList, useMay, useTask } from '../../live/hooks';
import { usePast } from '../../updates/use-past';
import { type Change, causeOf, undoOf, useChanges } from './use-changes';

const NEAR = 2 * HOUR;
type Diff = Extract<TalkPart, { type: 'diff' }>;
export type Repair =
  | { type: 'task'; task: Task }
  | { type: 'pull'; app: string; pending: PendingChange }
  | { type: 'update'; id: string; to: string; skips?: string }
  | { type: 'undo'; app: string; id: string; to?: string; skips?: string }
  | { type: 'action'; fix: NonNullable<Issue['fix']> };
export interface Incident {
  cause?: Change;
  app?: string;
  text?: string;
  byAssistant: boolean;
  investigating: boolean;
  files: UpdateFile[];
  update?: { to: string; steps: readonly UpdateStep[]; startedAt?: number };
  repair?: Repair;
}
const turned = (files: readonly UpdateFile[]) =>
  files.map(({ path, before, after }) => ({ path, before: after, after: before }));

export function useIncident(issue: Issue | undefined): Incident {
  const { list } = useChanges();
  const may = useMay('change');
  const mayUpdate = useMay('updates');
  const waiting = useList('waiting') as readonly Waiting[];
  const report = useList('reports').find((one) => one.issue === issue?.id);
  const task = useTask(report?.task);
  const app = issue?.app ?? (issue?.kind === 'app' ? issue.on : undefined);
  const pending = useCall('apps.setup', app ? { id: app } : null, { every: 15_000 }).data?.pending;
  const past = usePast().data;
  return useMemo(() => {
    const base = { app, byAssistant: Boolean(report?.text), investigating: report?.state === 'busy' };
    if (!issue) return { ...base, files: [] };
    const cause = causeOf(issue, list);
    const text = report?.text || issue.why;
    const diffs = (report?.parts ?? []).filter((part): part is Diff => part.type === 'diff');
    if (task && diffs.length)
      return {
        ...base,
        cause,
        text,
        files: diffs.map(({ path, before, after }) => ({ path, before, after })),
        repair: { type: 'task', task },
      };
    if (app && pending && (pending.state === 'open' || pending.state === 'merging') && may)
      return { ...base, cause, text, files: pending.files, repair: { type: 'pull', app, pending } };
    const failed = issue.rule.startsWith('updates.failed')
      ? waiting.find((one) => one.target.id === issue.on && one.state === 'failed')
      : undefined;
    if (failed)
      return {
        ...base,
        cause,
        text,
        files: turned(failed.files),
        update: {
          to: failed.available,
          steps: failed.steps,
          startedAt: past?.find((one) => one.target.id === issue.on && one.available === failed.available)?.startedAt,
        },
        ...(failed.undo &&
          mayUpdate && {
            repair: { type: 'update', id: failed.id, to: failed.installed, skips: failed.available } as const,
          }),
      };
    const run =
      cause &&
      past?.find(
        (one) =>
          one.target.id === cause.app && one.available === cause.after && Math.abs(one.startedAt - cause.at) < NEAR,
      );
    if (run?.undo && run.state !== 'rolledBack' && mayUpdate)
      return {
        ...base,
        cause,
        text,
        files: turned(run.files),
        update: { to: run.available, steps: run.steps, startedAt: run.startedAt },
        repair: { type: 'update', id: run.id, to: run.installed, skips: run.available },
      };
    const undo = cause && undoOf(cause);
    if (cause?.app && undo && may)
      return { ...base, cause, text, files: [], repair: { type: 'undo', app: cause.app, id: undo, to: cause.before } };
    return {
      ...base,
      cause,
      text,
      files: [],
      ...(issue.fix && { repair: { type: 'action', fix: issue.fix } as const }),
    };
  }, [issue, list, report, task, pending, past, waiting, app, may, mayUpdate]);
}
