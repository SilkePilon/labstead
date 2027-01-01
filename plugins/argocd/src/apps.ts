import { type Draft, type gitops, publicRepo } from '@labstead/sdk';
import { type Raw, type Thing, timeOf } from '../../kubernetes/src/api/objects.ts';
import type { Piece } from '../../kubernetes/src/gitops/link.ts';
import { cleanPath } from '../../kubernetes/src/gitops/repo.ts';
import { type GitPlace, sourcesOf } from '../../kubernetes/src/gitops/source.ts';
import type { Slim } from '../../kubernetes/src/live/types.ts';
import { titleOf } from '../../kubernetes/src/read/words.ts';

export type GitopsDraft = Draft<typeof gitops>;

export interface Application extends Slim {
  sync: string;
  health: string;
  healthText?: string | undefined;
  revision?: string | undefined;
  repo?: string | undefined;
  path?: string | undefined;
  branch?: string | undefined;
  chart?: string | undefined;
  from?: { chart: string; chartSource: string; chartVersion: string } | undefined;
  places: GitPlace[];
  automatic: boolean;
  skipped: boolean;
  phase?: string | undefined;
  message?: string | undefined;
  finishedAt?: number | undefined;
  faults: string[];
  different: Piece[];
  pieces: Piece[];
  history: { id: number; revision: string; at?: number | undefined }[];
}

const MOST = 300;
const cut = (text: string | undefined, most = 300) =>
  text && text.length > most ? `${text.slice(0, most)}…` : text || undefined;
const pieceOf = ({ kind, namespace = '', name }: Raw): Piece => ({ kind, space: namespace, name });
export const revisionOf = ({ revision, revisions }: Raw): string | undefined =>
  revision || revisions?.findLast((one: string) => /^[0-9a-f]{40}$/.test(one)) || revisions?.[0];

export function slimApplication(thing: Thing): Application {
  const { metadata, spec = {}, status = {} } = thing;
  const sources = sourcesOf(thing);
  const main =
    sources.find(({ chart, path }) => !chart && path) ?? sources.find(({ chart }) => !chart) ?? sources[0] ?? {};
  const chart = sources.find((source) => source.chart);
  const resources: Raw[] = (status.resources ?? []).slice(0, MOST);
  return {
    id: metadata.uid,
    space: metadata.namespace ?? '',
    name: metadata.name,
    labels: {},
    marks: {},
    created: timeOf(metadata.creationTimestamp),
    sync: status.sync?.status ?? 'Unknown',
    health: status.health?.status ?? 'Unknown',
    healthText: cut(status.health?.message),
    revision: revisionOf(status.sync ?? {}),
    repo: main.chart ? undefined : main.repoURL,
    path: main.path,
    branch: main.targetRevision ?? 'HEAD',
    from: chart && {
      chart: chart.chart,
      chartSource: /^(https?|oci):/.test(chart.repoURL) ? chart.repoURL : `oci://${chart.repoURL}`,
      chartVersion: String(chart.targetRevision),
    },
    chart: chart && `${chart.chart} ${chart.targetRevision}`,
    places: sources
      .filter((source) => !source.chart && source.path !== undefined)
      .map((source) => ({ repo: source.repoURL, branch: source.targetRevision, path: cleanPath(source.path) })),
    automatic: spec.syncPolicy?.automated !== undefined && spec.syncPolicy.automated?.enabled !== false,
    skipped: metadata.annotations?.['argocd.argoproj.io/skip-reconcile'] === 'true',
    phase: status.operationState?.phase,
    message: cut(status.operationState?.message, 500),
    finishedAt: timeOf(status.operationState?.finishedAt),
    faults: (status.conditions ?? [])
      .filter(({ type }: Raw) => /Error$/.test(type))
      .map(({ message }: Raw) => cut(message)!),
    different: resources.filter((one) => one.status === 'OutOfSync').map(pieceOf),
    pieces: resources.map(pieceOf),
    history: (status.history ?? [])
      .slice(-15)
      .map((entry: Raw) => ({ id: entry.id, revision: revisionOf(entry) ?? '', at: timeOf(entry.deployedAt) })),
  };
}

const faultNames: [RegExp, string][] = [
  [/authentication required|unauthorized|permission denied|could not read Username/i, 'No access to the repository'],
  [/repository not found|not found in repo/i, 'Repository not found'],
  [/app path does not exist/i, 'Path not found in the repository'],
  [/no such host|connection refused|i\/o timeout|deadline exceeded/i, 'Repository not reachable'],
  [/unable to resolve '[^']*' to a commit SHA|revision/i, 'Branch or tag not found'],
  [/helm template|failed to (parse|unmarshal)|error converting YAML|yaml:/i, 'A file has an error'],
  [/kustomize build/i, 'Kustomize has an error'],
  [/namespaces? "[^"]+" not found/i, 'Namespace not found'],
  [/is not permitted in project/i, 'Not allowed by the project in Argo CD'],
  [/field is immutable/i, 'A field that cannot change was changed'],
  [/is invalid/i, 'The cluster refuses a file'],
];
export const explainFault = (text: string): string =>
  faultNames.find(([test]) => test.test(text))?.[1] ?? cut(text, 160)!;

const healthStates = {
  Healthy: 'healthy',
  Progressing: 'rebuilding',
  Degraded: 'degraded',
  Missing: 'failed',
} as const;
const words = (pieces: Piece[]) => {
  const names = pieces.slice(0, 3).map(({ kind, name }) => `${kind} ${name}`);
  return pieces.length > 3 ? `${names.join(', ')} and ${pieces.length - 3} more` : names.join(', ');
};

export const webLink = (repo: string | undefined): string | undefined => repo && publicRepo(repo);

export const keyOf = ({ space, name }: Pick<Application, 'space' | 'name'>): string => `${space}/${name}`;

export function readApplication(app: Application, site: string | undefined): GitopsDraft {
  const running = app.phase === 'Running' || app.phase === 'Terminating';
  const failed = app.phase === 'Failed' || app.phase === 'Error';
  const fault = app.faults[0] ?? (failed ? app.message : undefined);
  const state = running ? 'syncing' : app.sync === 'Synced' ? 'synced' : 'outOfSync';
  const problem = app.skipped
    ? 'Paused in Argo CD'
    : fault
      ? explainFault(fault)
      : app.healthText && app.health === 'Degraded'
        ? app.healthText
        : state === 'outOfSync'
          ? app.different.length > 0
            ? `Differs: ${words(app.different)}`
            : undefined
          : undefined;
  const health = healthStates[app.health as keyof typeof healthStates];
  return {
    id: keyOf(app),
    name: titleOf(app.name),
    ...(site ? { link: `${site}/applications/${app.space}/${app.name}` } : {}),
    state,
    ...(app.faults.length > 0 && app.sync === 'Unknown' ? { health: 'failed' as const } : health ? { health } : {}),
    repo: webLink(app.repo),
    path: app.path ?? app.chart,
    branch: app.branch === 'HEAD' ? undefined : app.branch,
    commit: app.revision,
    syncedAt: app.finishedAt ?? app.history.at(-1)?.at,
    automatic: app.automatic && !app.skipped,
    problem,
    cannot: [app.automatic ? 'resume' : 'pause', ...(app.history.length < 2 ? ['undo'] : [])],
  };
}
