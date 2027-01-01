import { type AnyLab, listAll, statusOf } from '../api/client.ts';
import type { Meta, Raw } from '../api/objects.ts';
import { amountOf } from '../api/quantity.ts';
import { type Cluster, eachOf } from './cluster.ts';

export interface Load {
  cpu?: number | undefined;
  memory?: number | undefined;
}
export interface NodeUsage extends Load {
  diskUsed?: number | undefined;
  diskSize?: number | undefined;
  received?: number | undefined;
  sent?: number | undefined;
  download?: number | undefined;
  upload?: number | undefined;
  at: number;
  netAt?: number | undefined;
  booted?: number | undefined;
}
export interface PodUsage extends Load {
  containers: Record<string, Load>;
  at: number;
}
export interface ClaimUsage {
  used: number;
  size: number;
  at: number;
}

const metric = { group: 'metrics.k8s.io', version: 'v1beta1', kind: 'PodMetrics', spaced: true } as const;
const FULL_EVERY = 55_000;
const SUMMARY_LIMIT = '4s';
const SLOW_AGAIN = 300_000;
const KEPT = 180_000;
const virtualCard =
  /^(lo|veth|cni|flannel|docker|br-|cali|cilium|lxc|kube|vxlan|tunl|tailscale|wg|dummy|nodelocaldns|ovn|genev|weave|virbr)/;

interface Interface {
  name: string;
  rxBytes?: number;
  txBytes?: number;
}
const sumCards = (network: Raw): { received: number; sent: number } | undefined => {
  const cards: Interface[] = network?.interfaces ?? (network?.name ? [network] : []);
  const real = cards.filter(({ name, rxBytes }) => rxBytes !== undefined && !virtualCard.test(name));
  if (real.length === 0) return undefined;
  const sum = (key: 'rxBytes' | 'txBytes') => real.reduce((total, card) => total + (card[key] ?? 0), 0);
  return { received: sum('rxBytes'), sent: sum('txBytes') };
};
const cores = (nano: number | undefined) => (nano === undefined ? undefined : nano / 1e9);
const loadOf = ({ cpu, memory }: Raw): Load => ({ cpu: cores(cpu?.usageNanoCores), memory: memory?.workingSetBytes });
const loadFrom = (usage: Raw): Load => ({ cpu: amountOf(usage?.cpu), memory: amountOf(usage?.memory) });
const speed = (now: number, before: number | undefined, seconds: number) =>
  before === undefined || now < before || seconds <= 0 ? undefined : (now - before) / seconds;

export class Usage {
  readonly nodes = new Map<string, NodeUsage>();
  readonly pods = new Map<string, PodUsage>();
  readonly claims = new Map<string, ClaimUsage>();
  summary: 'new' | 'open' | 'denied' = 'new';
  metrics: 'new' | 'open' | 'denied' | 'absent' = 'new';
  rounds = 0;
  #fullAt = 0;
  #triedAt = 0;
  #slow = new Map<string, number>();

  async round(lab: AnyLab, cluster: Cluster): Promise<void> {
    this.rounds++;
    const now = Date.now();
    if (now - this.#triedAt > 600_000) {
      this.summary = 'new';
      this.metrics = 'new';
      this.#triedAt = now;
    }
    const server = cluster.has('metrics.k8s.io') && (await this.#fromServer(lab, cluster));
    const full = now - this.#fullAt > FULL_EVERY;
    if (full || !server) {
      await this.#fromKubelets(lab, cluster, full, server);
      if (full) this.#fullAt = now;
    }
    this.#forget(now);
  }

  async #fromServer(lab: AnyLab, cluster: Cluster): Promise<boolean> {
    if (this.metrics === 'denied') return false;
    interface Entry {
      metadata: Meta;
      timestamp: string;
      usage?: unknown;
      containers?: { name: string; usage: unknown }[];
    }
    try {
      const at = Date.now();
      const spaces = cluster.scopes;
      const [nodes, ...pods] = await Promise.all([
        spaces[0] === undefined ? listAll<Entry>(lab, { ...metric, plural: 'nodes', spaced: false }) : [],
        ...spaces.map((space) => listAll<Entry>(lab, { ...metric, plural: 'pods' }, { space })),
      ]);
      for (const { metadata, usage } of nodes)
        this.nodes.set(metadata.name, { ...this.nodes.get(metadata.name), ...loadFrom(usage), at });
      const ids = new Map(cluster.reflectors.pods.all.map(({ space, name, id }) => [`${space}/${name}`, id]));
      for (const { metadata, containers = [] } of pods.flat()) {
        const id = ids.get(`${metadata.namespace}/${metadata.name}`);
        if (id) this.#setPod(id, Object.fromEntries(containers.map(({ name, usage }) => [name, loadFrom(usage)])), at);
      }
      this.metrics = 'open';
      return pods.flat().length > 0;
    } catch (error) {
      if (statusOf(error) === 403) this.metrics = 'denied';
      return false;
    }
  }

  #setPod(id: string, containers: Record<string, Load>, at: number): void {
    const all = Object.values(containers);
    const sum = (key: keyof Load) =>
      all.some((load) => load[key] !== undefined)
        ? all.reduce((total, load) => total + (load[key] ?? 0), 0)
        : undefined;
    this.pods.set(id, { containers, cpu: sum('cpu'), memory: sum('memory'), at });
  }

  async #fromKubelets(lab: AnyLab, cluster: Cluster, full: boolean, knowsLoad: boolean): Promise<void> {
    if (this.summary === 'denied') return;
    const nodes = cluster.reflectors.nodes.all.filter(
      ({ name, ready }) => ready === 'yes' && (this.#slow.get(name) ?? 0) < Date.now(),
    );
    await eachOf(nodes, async ({ name }) => {
      try {
        const answer = await lab.get(`/api/v1/nodes/${name}/proxy/stats/summary`, {
          query: full ? {} : { only_cpu_and_memory: true },
          timeout: SUMMARY_LIMIT,
        });
        this.summary = 'open';
        this.#take(name, answer, full, knowsLoad);
      } catch (error) {
        if (statusOf(error) === 403) this.summary = 'denied';
        else this.#slow.set(name, Date.now() + SLOW_AGAIN);
      }
    });
  }

  #take(name: string, { node, pods = [] }: Raw, full: boolean, knowsLoad: boolean): void {
    const at = Date.now();
    const before = this.nodes.get(name);
    const next: NodeUsage = { ...before, at, ...(knowsLoad && before ? {} : loadOf(node)) };
    if (full) {
      next.diskUsed = node.fs?.usedBytes;
      next.diskSize = node.fs?.capacityBytes;
      const cards = sumCards(node.network);
      if (cards) {
        const seconds = (at - (before?.netAt ?? at)) / 1000;
        next.download = speed(cards.received, before?.received, seconds);
        next.upload = speed(cards.sent, before?.sent, seconds);
        Object.assign(next, cards, { netAt: at });
      }
    }
    this.nodes.set(name, next);
    for (const { podRef, containers = [], volume = [] } of pods) {
      if (!knowsLoad)
        this.#setPod(podRef.uid, Object.fromEntries(containers.map((one: Raw) => [one.name, loadOf(one)])), at);
      for (const { pvcRef, usedBytes, capacityBytes } of volume) {
        if (!pvcRef || usedBytes === undefined) continue;
        const wholeDisk =
          capacityBytes === node.fs?.capacityBytes || capacityBytes === node.runtime?.imageFs?.capacityBytes;
        if (wholeDisk) this.claims.delete(`${pvcRef.namespace}/${pvcRef.name}`);
        else this.claims.set(`${pvcRef.namespace}/${pvcRef.name}`, { used: usedBytes, size: capacityBytes, at });
      }
    }
  }

  #forget(now: number): void {
    for (const store of [this.nodes, this.pods, this.claims] as Map<string, { at: number }>[])
      for (const [key, { at }] of store) if (now - at > KEPT) store.delete(key);
  }
}

let current: Usage | undefined;
export const theUsage = (): Usage => (current ??= new Usage());
