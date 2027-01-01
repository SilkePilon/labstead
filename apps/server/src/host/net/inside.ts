import { isIP } from 'node:net';
import { HostError } from '@labstead/sdk/runtime';

export interface ServiceName {
  service: string;
  namespace: string;
  pod?: string;
  sure: boolean;
}
const label = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;

export function readService(host: string): ServiceName | undefined {
  if (isIP(host)) return undefined;
  const [name = '', domain] = host.split(/\.svc(?:\.|$)/, 2);
  const labels = name.split('.');
  const most = domain === undefined ? 2 : 3;
  if (labels.length < 2 || labels.length > most || !labels.every((one) => label.test(one))) return undefined;
  const [namespace, service, pod] = labels.reverse() as [string, string, string?];
  return { service, namespace, ...(pod ? { pod } : {}), sure: domain === '' || domain === 'cluster.local' };
}

export const inCluster = (): boolean =>
  process.env.KUBERNETES_SERVICE_HOST !== undefined && !process.env.LABSTEAD_KUBECONFIG;

const sentences = {
  cluster:
    'This address only works inside a cluster: connect that cluster, install the site in it, or use another address such as its route',
  forward:
    'This address only works inside the cluster: allow port-forward for the account of the cluster, install the site in the cluster, or use another address such as its route',
  docker:
    'This name only works inside Docker on its own machine: publish the port of the app, connect Docker over SSH, or use another address',
  ssh: 'This name only works inside Docker on its own machine: allow TCP forwarding in its SSH server, publish the port of the app, or use another address',
};

const notes: typeof sentences = {
  cluster: 'Only reachable inside its cluster. Connect that cluster, or enter another address',
  forward: 'Only reachable inside the cluster. Allow port-forward for its account, or enter another address',
  docker: 'Only reachable inside Docker. Publish its port, or enter another address',
  ssh: 'Only reachable inside Docker. Allow TCP forwarding in its SSH server, or enter another address',
};

export const onlyInside = (kind: keyof typeof sentences): HostError =>
  new HostError('name', sentences[kind], { inside: kind });
export const isOnlyInside = (error: unknown): error is HostError =>
  error instanceof HostError && error.details?.inside !== undefined;
export const noteOfInside = ({ details }: HostError) => notes[details!.inside as keyof typeof notes];
