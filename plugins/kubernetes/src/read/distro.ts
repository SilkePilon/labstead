import type { Node } from '../live/types.ts';

export type Distro =
  | 'k3s'
  | 'rke2'
  | 'k0s'
  | 'microk8s'
  | 'talos'
  | 'kind'
  | 'k3d'
  | 'minikube'
  | 'openshift'
  | 'docker'
  | 'cloud'
  | 'kubeadm'
  | 'other';

const names: Record<Distro, string> = {
  k3s: 'K3s',
  rke2: 'RKE2',
  k0s: 'k0s',
  microk8s: 'MicroK8s',
  talos: 'Talos Linux',
  kind: 'kind',
  k3d: 'k3d',
  minikube: 'minikube',
  openshift: 'OpenShift',
  docker: 'Docker Desktop',
  cloud: 'Kubernetes',
  kubeadm: 'Kubernetes',
  other: 'Kubernetes',
};
export const distroName = (distro: Distro): string => names[distro];
export const logoOf: Record<Distro, string> = {
  k3s: 'k3s',
  rke2: 'rancher',
  k0s: 'k0s',
  microk8s: 'microk8s',
  talos: 'talos',
  kind: 'kubernetes',
  k3d: 'k3s',
  minikube: 'kubernetes',
  openshift: 'openshift',
  docker: 'docker',
  cloud: 'kubernetes',
  kubeadm: 'kubernetes',
  other: 'kubernetes',
};

export function distroOf(version: string, nodes: Node[]): Distro {
  const some = (test: (node: Node) => boolean) => nodes.some(test);
  if (some(({ provider }) => provider.startsWith('kind://'))) return 'kind';
  if (some(({ labels }) => 'minikube.k8s.io/version' in labels)) return 'minikube';
  if (some(({ name }) => /^docker-desktop$/.test(name))) return 'docker';
  if (version.includes('+k3s'))
    return some(({ name, provider }) => name.startsWith('k3d-') || provider.startsWith('k3s://k3d-')) ? 'k3d' : 'k3s';
  if (version.includes('+rke2')) return 'rke2';
  if (version.includes('+k0s')) return 'k0s';
  if (
    some(({ labels }) => Object.keys(labels).some((key) => key.startsWith('microk8s.io/') || key.includes('microk8s')))
  )
    return 'microk8s';
  if (some(({ system }) => system.startsWith('Talos'))) return 'talos';
  if (some(({ labels }) => 'node.openshift.io/os_id' in labels)) return 'openshift';
  if (/-(gke|eks|aks)/.test(version) || some(({ provider }) => /^(gce|aws|azure):/.test(provider))) return 'cloud';
  if (some(({ marks }) => 'kubeadm.alpha.kubernetes.io/cri-socket' in marks)) return 'kubeadm';
  return 'other';
}

export const isServer = ({ labels }: Node): boolean =>
  'node-role.kubernetes.io/control-plane' in labels ||
  'node-role.kubernetes.io/master' in labels ||
  labels['node.kubernetes.io/microk8s-controlplane'] !== undefined;
