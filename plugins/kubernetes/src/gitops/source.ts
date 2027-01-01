import { type AnyLab, find } from '../api/client.ts';
import type { Raw, Thing } from '../api/objects.ts';
import { resources } from '../api/resources.ts';
import type { GitOps } from '../read/groups.ts';
import { cleanPath } from './repo.ts';

export interface GitPlace {
  repo: string;
  branch: string | undefined;
  path: string;
}
export interface ChartPlace {
  source: string;
  chart: string;
  version: string;
}
export interface Origin {
  gitops: GitOps;
  thing: Thing;
  git: GitPlace[];
  chart?: ChartPlace & { index?: number };
  values?: Raw;
  valueFiles: { place: GitPlace; path: string }[];
  definedBy?: Origin;
}

export const sourcesOf = (app: Thing): Raw[] => app.spec?.sources ?? (app.spec?.source ? [app.spec.source] : []);
export const isCommit = (ref: string | undefined) => /^[0-9a-f]{40}$/.test(ref ?? '');

const parentOf = (thing: Thing): GitOps | undefined => {
  const kustomization = thing.metadata.labels?.['kustomize.toolkit.fluxcd.io/name'];
  if (kustomization)
    return {
      by: 'flux',
      type: 'Kustomization',
      name: kustomization,
      space: thing.metadata.labels!['kustomize.toolkit.fluxcd.io/namespace'] ?? 'flux-system',
    };
  const [tracked] = (thing.metadata.annotations?.['argocd.argoproj.io/tracking-id'] ?? '').split(':');
  const name = tracked || thing.metadata.labels?.['app.kubernetes.io/instance'];
  if (!name || name === thing.metadata.name || (thing.kind !== 'Application' && !tracked)) return undefined;
  const [first = '', second] = name.split('_');
  return {
    by: 'argocd',
    type: 'Application',
    name: second ?? first,
    space: second ? first : (thing.metadata.namespace ?? 'argocd'),
  };
};

export async function argoApp(lab: AnyLab, { name, space }: GitOps): Promise<Thing | undefined> {
  for (const place of space ? [space] : ['argocd', 'argo-cd']) {
    const app = await find(lab, resources.argoApps, place, name);
    if (app) return app;
  }
  return undefined;
}

async function readArgo(lab: AnyLab, gitops: GitOps): Promise<Origin | undefined> {
  const thing = await argoApp(lab, gitops);
  if (!thing) return undefined;
  const sources = sourcesOf(thing);
  const place = (source: Raw): GitPlace => ({
    repo: source.repoURL,
    branch: source.targetRevision,
    path: cleanPath(source.path),
  });
  const index = sources.findIndex(({ chart }) => chart);
  const charted = sources[index];
  const git = sources.filter(({ chart, path }) => !chart && path !== undefined).map(place);
  const helm = charted?.helm ?? sources.find(({ helm: one }) => one)?.helm ?? {};
  const valueFiles = ((helm.valueFiles ?? []) as string[]).flatMap((file) => {
    const [, ref, path] = /^\$([^/]+)\/(.*)$/.exec(file) ?? [];
    const from = ref ? sources.find((source) => source.ref === ref) : git[0] && sources.find(({ chart }) => !chart);
    if (!from) return [];
    const base = place(from);
    return [{ place: base, path: ref ? cleanPath(path) : cleanPath(`${base.path}/${file}`) }];
  });
  return {
    gitops: { ...gitops, space: thing.metadata.namespace },
    thing,
    git,
    valueFiles,
    ...(charted
      ? {
          chart: {
            source: /^(https?|oci):/.test(charted.repoURL) ? charted.repoURL : `oci://${charted.repoURL}`,
            chart: charted.chart,
            version: charted.targetRevision,
            index: thing.spec.sources ? index : -1,
          },
        }
      : {}),
    ...(helm.valuesObject
      ? { values: helm.valuesObject }
      : helm.values
        ? { values: await lab.yaml.parse(helm.values) }
        : {}),
  };
}

const refOf = ({ ref = {} }: Raw): string | undefined =>
  ref.branch ?? ref.tag ?? ref.name?.replace(/^refs\/(heads|tags)\//, '') ?? ref.commit;

async function fluxSource(lab: AnyLab, { kind, name, namespace }: Raw, space: string): Promise<Thing | undefined> {
  const known = {
    GitRepository: resources.gitRepositories,
    OCIRepository: resources.ociRepositories,
    HelmRepository: resources.helmRepositories,
  }[kind as string];
  return known && find(lab, known, namespace ?? space, name);
}

async function readFlux(lab: AnyLab, gitops: GitOps): Promise<Origin | undefined> {
  const space = gitops.space ?? 'flux-system';
  const release = gitops.type === 'HelmRelease';
  const thing = await find(lab, release ? resources.helmReleases : resources.kustomizations, space, gitops.name);
  if (!thing) return undefined;
  const { spec = {} } = thing;
  if (!release) {
    const source = await fluxSource(lab, spec.sourceRef ?? {}, space);
    return {
      gitops,
      thing,
      valueFiles: [],
      git:
        source?.kind === 'GitRepository' || source?.spec?.ref
          ? [{ repo: source!.spec.url, branch: refOf(source!.spec) ?? 'main', path: cleanPath(spec.path) }]
          : [],
    };
  }
  const inline = spec.chart?.spec;
  const source = await fluxSource(lab, inline?.sourceRef ?? spec.chartRef ?? {}, space);
  const chart: ChartPlace | undefined = inline
    ? { source: source?.spec?.url ?? '', chart: inline.chart, version: inline.version ?? '*' }
    : source?.spec?.url
      ? {
          source: source.spec.url.replace(/\/[^/]+$/, ''),
          chart: source.spec.url.split('/').pop(),
          version: source.spec.ref?.tag ?? source.spec.ref?.semver ?? '',
        }
      : undefined;
  return {
    gitops,
    thing,
    git: [],
    valueFiles: [],
    ...(chart ? { chart } : {}),
    ...(spec.values ? { values: spec.values } : {}),
  };
}

export async function originOf(lab: AnyLab, gitops: GitOps, depth = 0): Promise<Origin | undefined> {
  const origin = gitops.by === 'argocd' ? await readArgo(lab, gitops) : await readFlux(lab, gitops);
  if (!origin || depth > 3) return origin;
  const parent = parentOf(origin.thing);
  const definedBy =
    parent && !(parent.name === gitops.name && parent.type === gitops.type)
      ? await originOf(lab, parent, depth + 1)
      : undefined;
  return definedBy ? { ...origin, definedBy } : origin;
}
