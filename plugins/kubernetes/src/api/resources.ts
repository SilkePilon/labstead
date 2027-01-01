export interface Resource {
  group: string;
  version: string;
  plural: string;
  kind: string;
  spaced: boolean;
}

const make =
  (group: string, version: string) =>
  (plural: string, kind: string, spaced = true): Resource => ({ group, version, plural, kind, spaced });
const core = make('', 'v1');
const apps = make('apps', 'v1');
const batch = make('batch', 'v1');
const networking = make('networking.k8s.io', 'v1');
const gateway = make('gateway.networking.k8s.io', 'v1');

export const resources = {
  nodes: core('nodes', 'Node', false),
  namespaces: core('namespaces', 'Namespace', false),
  pods: core('pods', 'Pod'),
  services: core('services', 'Service'),
  claims: core('persistentvolumeclaims', 'PersistentVolumeClaim'),
  volumes: core('persistentvolumes', 'PersistentVolume', false),
  events: core('events', 'Event'),
  secrets: core('secrets', 'Secret'),
  configMaps: core('configmaps', 'ConfigMap'),
  accounts: core('serviceaccounts', 'ServiceAccount'),
  deployments: apps('deployments', 'Deployment'),
  statefulSets: apps('statefulsets', 'StatefulSet'),
  daemonSets: apps('daemonsets', 'DaemonSet'),
  replicaSets: apps('replicasets', 'ReplicaSet'),
  revisions: apps('controllerrevisions', 'ControllerRevision'),
  jobs: batch('jobs', 'Job'),
  cronJobs: batch('cronjobs', 'CronJob'),
  ingresses: networking('ingresses', 'Ingress'),
  ingressClasses: networking('ingressclasses', 'IngressClass', false),
  storageClasses: make('storage.k8s.io', 'v1')('storageclasses', 'StorageClass', false),
  budgets: make('policy', 'v1')('poddisruptionbudgets', 'PodDisruptionBudget'),
  gateways: gateway('gateways', 'Gateway'),
  httpRoutes: gateway('httproutes', 'HTTPRoute'),
  ingressRoutes: make('traefik.io', 'v1alpha1')('ingressroutes', 'IngressRoute'),
  middlewares: make('traefik.io', 'v1alpha1')('middlewares', 'Middleware'),
  certificates: make('cert-manager.io', 'v1')('certificates', 'Certificate'),
  postgres: make('postgresql.cnpg.io', 'v1')('clusters', 'Cluster'),
  machines: make('kubevirt.io', 'v1')('virtualmachines', 'VirtualMachine'),
  plans: make('upgrade.cattle.io', 'v1')('plans', 'Plan'),
  helmCharts: make('helm.cattle.io', 'v1')('helmcharts', 'HelmChart'),
  definitions: make('apiextensions.k8s.io', 'v1')('customresourcedefinitions', 'CustomResourceDefinition', false),
  argoApps: make('argoproj.io', 'v1alpha1')('applications', 'Application'),
  kustomizations: make('kustomize.toolkit.fluxcd.io', 'v1')('kustomizations', 'Kustomization'),
  helmReleases: make('helm.toolkit.fluxcd.io', 'v2')('helmreleases', 'HelmRelease'),
  gitRepositories: make('source.toolkit.fluxcd.io', 'v1')('gitrepositories', 'GitRepository'),
  ociRepositories: make('source.toolkit.fluxcd.io', 'v1')('ocirepositories', 'OCIRepository'),
  helmRepositories: make('source.toolkit.fluxcd.io', 'v1')('helmrepositories', 'HelmRepository'),
} as const satisfies Record<string, Resource>;
export type ResourceId = keyof typeof resources;

export function pathOf(resource: Resource, space?: string, name?: string, sub?: string): string {
  const base = resource.group === '' ? `/api/${resource.version}` : `/apis/${resource.group}/${resource.version}`;
  const scope = resource.spaced && space !== undefined ? `/namespaces/${encodeURIComponent(space)}` : '';
  const end = [name, sub].filter((part) => part !== undefined && part !== '').map((part) => `/${part}`);
  return `${base}${scope}/${resource.plural}${end.join('')}`;
}

const byKind = new Map<string, Resource>(
  Object.values(resources).map((resource) => [`${resource.group}/${resource.kind}`, resource]),
);

export const resourceOf = (group: string, kind: string): Resource | undefined => byKind.get(`${group}/${kind}`);
export const splitApi = (apiVersion: string): { group: string; version: string } => {
  const [first = '', second] = apiVersion.split('/');
  return second === undefined ? { group: '', version: first } : { group: first, version: second };
};
