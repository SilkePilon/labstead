import { HostError, type Source } from '@labstead/sdk';
import { type AnyLab, change, clear, read } from '../../kubernetes/src/api/client.ts';
import { type Raw, type Thing, timeOf } from '../../kubernetes/src/api/objects.ts';
import { pathOf, resources } from '../../kubernetes/src/api/resources.ts';
import { explainFault, revisionOf } from './apps.ts';

export interface Target {
  id: string;
  name: string;
  from?: Source[];
}
const REFRESH = 'argocd.argoproj.io/refresh';
const SKIP = 'argocd.argoproj.io/skip-reconcile';
const PAUSED = 'labstead/automated';

const placeOf = (lab: AnyLab, item: Target) => {
  const id = item.from?.find(({ connection }) => connection === lab.connection.id)?.id ?? item.id;
  const [space = '', name = ''] = id.split('/');
  return { space, name, path: pathOf(resources.argoApps, space, name) };
};
const merge = (lab: AnyLab, path: string, patch: unknown) => change(lab, path, patch, 'merge');

export async function refresh(lab: AnyLab, { item }: { item: Target }): Promise<void> {
  const { space, name, path } = placeOf(lab, item);
  const before = await read(lab, resources.argoApps, space, name);
  await merge(lab, path, { metadata: { annotations: { [REFRESH]: 'normal' } } });
  for (let turn = 0; turn < 60; turn++) {
    await lab.sleep(1000);
    const now = await read(lab, resources.argoApps, space, name);
    if (now.metadata.annotations?.[REFRESH] === undefined && now.status?.reconciledAt !== before.status?.reconciledAt) {
      const fault = (now.status?.conditions ?? []).find(({ type }: Raw) => type === 'ComparisonError');
      if (fault) throw new HostError('service', explainFault(fault.message));
      return;
    }
  }
  throw new HostError('timeout', 'Argo CD does not answer. Check if its controller runs');
}

async function waitDone(lab: AnyLab, space: string, name: string, since: number): Promise<Thing> {
  let said = '';
  const told = new Set<string>();
  const tell = (text: string | undefined, level?: 'error') => {
    if (!text || told.has(text)) return;
    told.add(text);
    lab.print(text, level);
  };
  for (let turn = 0; turn < 900; turn++) {
    await lab.sleep(1000);
    const app = await read(lab, resources.argoApps, space, name);
    const { operationState: state } = app.status ?? {};
    if (app.operation || !state || (timeOf(state.startedAt) ?? 0) < since - 2000) {
      if (turn > 60 && app.operation)
        throw new HostError('timeout', 'Argo CD does not start the sync. Check if its controller runs');
      continue;
    }
    for (const { kind, name: part, status, message } of (state.syncResult?.resources ?? []) as Raw[])
      if (status) tell(`${kind} ${part}: ${message || status}`, status === 'SyncFailed' ? 'error' : undefined);
    if (state.phase !== 'Running') tell(state.message);
    if (state.phase === 'Succeeded') return app;
    if (state.phase === 'Failed' || state.phase === 'Error') {
      const failed = (state.syncResult?.resources ?? []).find(({ status }: Raw) => status === 'SyncFailed');
      throw new HostError(
        'service',
        failed
          ? `${failed.kind} ${failed.name}: ${explainFault(failed.message)}`
          : explainFault(state.message ?? 'The sync failed'),
      );
    }
    const done = (state.syncResult?.resources ?? []).filter(({ status }: Raw) => status).length;
    const text = done > 0 ? `${done} parts synced` : 'Syncing…';
    if (text !== said) lab.step((said = text));
  }
  throw new HostError('timeout', 'The sync did not finish within 15 minutes');
}

const notRunning = (app: Thing) => {
  if (app.operation || app.status?.operationState?.phase === 'Running')
    throw new HostError('input', 'A sync already runs');
};

export async function sync(lab: AnyLab, { item }: { item: Target }): Promise<void> {
  const { space, name, path } = placeOf(lab, item);
  const app = await read(lab, resources.argoApps, space, name);
  notRunning(app);
  const since = Date.now();
  const { syncPolicy = {} } = app.spec ?? {};
  await merge(lab, path, {
    operation: {
      initiatedBy: { username: 'labstead' },
      sync: {
        prune: syncPolicy.automated?.prune === true,
        syncOptions: syncPolicy.syncOptions ?? [],
        syncStrategy: { hook: {} },
      },
      ...(syncPolicy.retry ? { retry: syncPolicy.retry } : {}),
    },
  });
  await waitDone(lab, space, name, since);
}

export async function undo(
  lab: AnyLab,
  { item, input }: { item: Target; input: { commit?: string } },
): Promise<string> {
  const { space, name, path } = placeOf(lab, item);
  const app = await read(lab, resources.argoApps, space, name);
  notRunning(app);
  const history: Raw[] = app.status?.history ?? [];
  const now = revisionOf(app.status?.sync ?? {});
  const entry = input?.commit
    ? history.findLast((one) => revisionOf(one)?.startsWith(input.commit!))
    : history.findLast((one) => revisionOf(one) !== now);
  if (!entry)
    throw new HostError(
      'input',
      input?.commit ? `Argo CD does not know the commit ${input.commit}` : 'There is no earlier version',
    );
  if (app.spec?.syncPolicy?.automated) {
    await merge(lab, path, {
      metadata: { annotations: { [PAUSED]: JSON.stringify(app.spec.syncPolicy.automated) } },
      spec: { syncPolicy: { automated: null } },
    });
  }
  const since = Date.now();
  const revisions = entry.sources
    ? { revisions: entry.revisions, sources: entry.sources }
    : { revision: entry.revision, source: entry.source };
  await merge(lab, path, {
    operation: {
      initiatedBy: { username: 'labstead' },
      sync: {
        ...revisions,
        prune: true,
        syncOptions: app.spec?.syncPolicy?.syncOptions ?? [],
        syncStrategy: { hook: {} },
      },
    },
  });
  await waitDone(lab, space, name, since);
  return 'Automatic sync is paused, so the earlier version stays until it is resumed';
}

export async function pause(lab: AnyLab, { item }: { item: Target }): Promise<string | undefined> {
  const { space, name, path } = placeOf(lab, item);
  const app = await read(lab, resources.argoApps, space, name);
  const { automated } = app.spec?.syncPolicy ?? {};
  if (!automated) return undefined;
  const parent = app.metadata.annotations?.['argocd.argoproj.io/tracking-id'];
  await merge(lab, path, {
    metadata: { annotations: { [PAUSED]: JSON.stringify(automated) } },
    spec: { syncPolicy: { automated: null } },
  });
  return parent ? `${parent.split(':')[0]} manages this app and may switch it on again` : undefined;
}

export async function resume(lab: AnyLab, { item }: { item: Target }): Promise<void> {
  const { space, name, path } = placeOf(lab, item);
  const app = await read(lab, resources.argoApps, space, name);
  const kept = app.metadata.annotations?.[PAUSED];
  const automated = kept ? JSON.parse(kept) : { prune: true, selfHeal: true };
  await merge(lab, path, {
    metadata: { annotations: { [PAUSED]: null, [SKIP]: null } },
    spec: { syncPolicy: { automated } },
  });
}

export async function differences(
  lab: AnyLab,
  item: Target,
): Promise<{ kind: string; name: string; namespace: string; state: string }[]> {
  const { space, name } = placeOf(lab, item);
  const app = await clear(read(lab, resources.argoApps, space, name));
  return ((app.status?.resources ?? []) as Raw[])
    .filter(
      ({ status, health }) =>
        status === 'OutOfSync' || (health?.status && !['Healthy', 'Suspended'].includes(health.status)),
    )
    .map((one) => ({
      kind: one.kind,
      name: one.name,
      namespace: one.namespace ?? '',
      state: one.status === 'OutOfSync' ? (one.requiresPruning ? 'Not in git' : 'Differs from git') : one.health.status,
    }));
}
