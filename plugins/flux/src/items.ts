import type { Draft, gitops } from '@labstead/sdk';
import { webLink } from '../../argocd/src/apps.ts';
import { conditionOf, type Raw, type Thing, timeOf } from '../../kubernetes/src/api/objects.ts';
import type { Piece } from '../../kubernetes/src/gitops/link.ts';
import { cleanPath } from '../../kubernetes/src/gitops/repo.ts';
import type { GitPlace } from '../../kubernetes/src/gitops/source.ts';
import type { Slim } from '../../kubernetes/src/live/types.ts';
import { titleOf } from '../../kubernetes/src/read/words.ts';

export type GitopsDraft = Draft<typeof gitops>;
export type Kind = 'Kustomization' | 'HelmRelease';
export interface SourceRef {
  kind: string;
  space: string;
  name: string;
}
export interface Synced extends Slim {
  kind: Kind;
  suspended: boolean;
  ready: 'yes' | 'no' | 'busy';
  reason: string;
  message: string;
  at?: number | undefined;
  revision?: string | undefined;
  path?: string | undefined;
  source?: SourceRef | undefined;
  parent?: string | undefined;
  chart?: string | undefined;
  release?: { space: string; name: string } | undefined;
  pieces: Piece[];
}

const MOST = 400;
const cut = (text = '') => (text.length > 400 ? `${text.slice(0, 400)}…` : text);

function readyOf(thing: Thing): Pick<Synced, 'ready' | 'reason' | 'message' | 'at'> {
  const ready = conditionOf(thing, 'Ready');
  const busy =
    conditionOf(thing, 'Reconciling')?.status === 'True' &&
    ready?.reason !== 'DependencyNotReady' &&
    ready?.status !== 'False';
  const seen = ready?.observedGeneration ?? thing.status?.observedGeneration ?? 0;
  const behind = seen < (thing.metadata.generation ?? 0);
  return {
    ready: busy || behind || !ready || ready.status === 'Unknown' ? 'busy' : ready.status === 'True' ? 'yes' : 'no',
    reason: ready?.reason ?? '',
    message: cut(ready?.message),
    at: timeOf(thing.status?.history?.[0]?.lastReconciled ?? ready?.lastTransitionTime),
  };
}

const base = (thing: Thing, kind: Kind) => {
  const { metadata, spec = {} } = thing;
  const labels = metadata.labels ?? {};
  const parent = labels['kustomize.toolkit.fluxcd.io/name'];
  return {
    id: metadata.uid,
    kind,
    space: metadata.namespace ?? '',
    name: metadata.name,
    labels: {},
    marks: {},
    created: timeOf(metadata.creationTimestamp),
    suspended: spec.suspend === true,
    parent:
      parent && !(kind === 'Kustomization' && parent === metadata.name)
        ? `Kustomization/${labels['kustomize.toolkit.fluxcd.io/namespace'] ?? 'flux-system'}/${parent}`
        : undefined,
    ...readyOf(thing),
  };
};

const refOf = (ref: Raw, space: string): SourceRef | undefined =>
  ref ? { kind: ref.kind, space: ref.namespace ?? space, name: ref.name } : undefined;

export const slimKustomization = (thing: Thing): Synced => {
  const { metadata, spec = {}, status = {} } = thing;
  return {
    ...base(thing, 'Kustomization'),
    revision: status.lastAppliedRevision,
    path: cleanPath(spec.path),
    source: refOf(spec.sourceRef, metadata.namespace ?? ''),
    pieces: (status.inventory?.entries ?? []).slice(0, MOST).map(({ id }: { id: string }) => {
      const [space = '', name = '', , kind = ''] = id.split('_');
      return { kind, space, name };
    }),
  };
};

export const slimRelease = (thing: Thing): Synced => {
  const { metadata, spec = {}, status = {} } = thing;
  const last = status.history?.[0];
  const space = spec.targetNamespace ?? metadata.namespace ?? '';
  const name = spec.releaseName ?? (spec.targetNamespace ? `${spec.targetNamespace}-${metadata.name}` : metadata.name);
  const chart = spec.chart?.spec;
  return {
    ...base(thing, 'HelmRelease'),
    revision: last?.chartVersion ?? status.lastAttemptedRevision,
    chart: last?.chartName ?? chart?.chart ?? spec.chartRef?.name,
    source: refOf(chart?.sourceRef ?? spec.chartRef, metadata.namespace ?? ''),
    release: { space, name: last?.name ?? name },
    pieces: [{ kind: 'Deployment', space, name: last?.name ?? name }],
  };
};

export interface FluxSource {
  kind: string;
  space: string;
  name: string;
  url: string;
  branch?: string | undefined;
  revision?: string | undefined;
  problem?: string | undefined;
  suspended: boolean;
}
export const readSource =
  (kind: string) =>
  (thing: Thing): FluxSource => {
    const { metadata, spec = {}, status = {} } = thing;
    const ready = conditionOf(thing, 'Ready');
    return {
      kind,
      space: metadata.namespace ?? '',
      name: metadata.name,
      url: spec.url ?? '',
      branch: spec.ref?.branch ?? spec.ref?.tag ?? spec.ref?.semver ?? spec.ref?.name,
      revision: status.artifact?.revision,
      problem: ready?.status === 'False' ? cut(ready.message) : undefined,
      suspended: spec.suspend === true,
    };
  };

const faults: [RegExp, string][] = [
  [
    /authentication required|unauthorized|permission denied|invalid credentials|403|401/i,
    'No access to the repository',
  ],
  [/repository not found|not found in repo/i, 'Repository not found'],
  [/path not found|no such file or directory|kustomization path/i, 'Path not found in the repository'],
  [/no such host|connection refused|i\/o timeout|dial tcp/i, 'Repository not reachable'],
  [/couldn't find remote ref|unable to (checkout|resolve)/i, 'Branch or tag not found'],
  [/kustomize build failed|accumulating resources|yaml:|MalformedYAML/i, 'A file has an error'],
  [/namespaces? "[^"]+" not found/i, 'Namespace not found'],
  [/field is immutable/i, 'A field that cannot change was changed'],
  [/is invalid|dry-run failed/i, 'The cluster refuses a file'],
  [
    /timeout waiting for|context deadline exceeded|failed early due to stalled|health check failed/i,
    'Apps do not become healthy',
  ],
];
const explain = ({ reason, message }: Pick<Synced, 'reason' | 'message'>): string => {
  const [, dependency] = /dependency '(?:[^/']+\/)?([^']+)'/.exec(message) ?? [];
  if (reason === 'DependencyNotReady') return `Waits for ${dependency ?? 'another Kustomization'}`;
  return faults.find(([test]) => test.test(message))?.[1] ?? cut(message);
};

export const keyOf = ({ kind, space, name }: Pick<Synced, 'kind' | 'space' | 'name'>) => `${kind}/${space}/${name}`;
const commitOf = (revision: string | undefined) => /(?:^|@|:|\/)([0-9a-f]{40})$/.exec(revision ?? '')?.[1];

export class Overview {
  readonly #items: Map<string, Synced>;
  readonly #sources: Map<string, FluxSource>;

  constructor(items: Synced[], sources: FluxSource[]) {
    this.#items = new Map(items.map((item) => [keyOf(item), item]));
    this.#sources = new Map(sources.map((source) => [`${source.kind}/${source.space}/${source.name}`, source]));
  }

  sourceOf({ source }: Synced): FluxSource | undefined {
    return source && this.#sources.get(`${source.kind}/${source.space}/${source.name}`);
  }

  placeOf(item: Synced): GitPlace | undefined {
    const source = this.sourceOf(item);
    if (item.kind === 'Kustomization' && source?.kind === 'GitRepository')
      return { repo: source.url, branch: source.branch, path: item.path ?? '' };
    const parent = item.parent && this.#items.get(item.parent);
    return parent ? this.placeOf(parent) : undefined;
  }

  chartOf(item: Synced): { chart?: string; chartSource?: string } {
    const url = this.sourceOf(item)?.url;
    if (item.kind !== 'HelmRelease' || !item.chart || !url || !/^(https?|oci):/.test(url)) return {};
    const own = item.source?.kind === 'OCIRepository';
    return { chart: item.chart, chartSource: own ? url.replace(/\/[^/]+$/, '') : url };
  }

  commitOf(item: Synced): string | undefined {
    const own = commitOf(item.revision);
    const parent = item.parent && this.#items.get(item.parent);
    return own ?? (item.kind === 'HelmRelease' && parent ? this.commitOf(parent) : undefined);
  }

  read(): GitopsDraft[] {
    return [...this.#items.values()].map((item) => {
      const source = this.sourceOf(item);
      const place = this.placeOf(item);
      const newer =
        item.kind === 'Kustomization' &&
        source?.revision !== undefined &&
        item.revision !== undefined &&
        source.revision !== item.revision;
      const waiting = item.reason === 'DependencyNotReady';
      const failed = item.ready === 'no' && !waiting;
      const problem = item.suspended
        ? 'Paused in Flux'
        : item.ready === 'no'
          ? explain(item)
          : source?.problem
            ? explain({ reason: '', message: source.problem })
            : undefined;
      return {
        id: keyOf(item),
        name: titleOf(item.name),
        state: item.suspended
          ? newer
            ? 'outOfSync'
            : 'synced'
          : item.ready === 'busy'
            ? 'syncing'
            : item.ready === 'no' || newer || source?.problem
              ? 'outOfSync'
              : 'synced',
        ...(item.suspended
          ? {}
          : {
              health: failed
                ? ('failed' as const)
                : item.ready === 'yes'
                  ? ('healthy' as const)
                  : item.ready === 'busy'
                    ? ('rebuilding' as const)
                    : ('degraded' as const),
            }),
        repo: webLink(place?.repo ?? (source?.kind === 'GitRepository' ? source.url : undefined)),
        path: item.kind === 'Kustomization' ? item.path || '/' : [item.chart, item.revision].filter(Boolean).join(' '),
        branch: place?.branch,
        commit: this.commitOf(item),
        syncedAt: item.at,
        automatic: !item.suspended,
        problem,
        cannot: [item.suspended ? 'pause' : 'resume'],
      };
    });
  }
}
