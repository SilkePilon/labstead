import { type AnyLab, listAll } from '../api/client.ts';
import type { Raw } from '../api/objects.ts';
import { resources } from '../api/resources.ts';
import type { Release } from '../read/groups.ts';
import type { Context } from './context.ts';
import { unpackJson } from './unpack.ts';

export interface ReleaseInfo {
  chart: string;
  version: string;
  source?: string;
  canChange: boolean;
}

export interface Stored {
  chart: string;
  version: string;
  values: Raw;
  defaults: Raw;
  revision: number;
}

export async function storedRelease(lab: AnyLab, { space, name }: Release): Promise<Stored | undefined> {
  const list = await listAll(lab, resources.secrets, {
    space,
    labels: `owner=helm,name=${name},status=deployed`,
  }).catch(() => []);
  const last = list.sort((a, b) => Number(b.metadata.labels?.version) - Number(a.metadata.labels?.version))[0];
  if (!last?.data?.release) return undefined;
  const release = await unpackJson(lab, atob(last.data.release));
  return {
    chart: release.chart?.metadata?.name ?? '',
    version: release.chart?.metadata?.version ?? '',
    values: release.config ?? {},
    defaults: release.chart?.values ?? {},
    revision: Number(last.metadata.labels?.version),
  };
}

export const knownSources = (lab: AnyLab): Map<string, string> =>
  new Map(
    String(lab.settings.charts ?? '')
      .split(/[\n,;]+/)
      .map((line) => line.trim().split(/\s*=\s*|\s+/))
      .filter(([name, source]) => name && /^(https?|oci):\/\//.test(source ?? ''))
      .map(([name, source]) => [name!, source!.replace(/\/$/, '')]),
  );

export async function releaseOf(lab: AnyLab, { group, origin }: Context): Promise<ReleaseInfo | undefined> {
  const from = origin?.chart;
  if (from) return { chart: from.chart, version: from.version, source: from.source, canChange: true };
  if (origin || !group.release) return undefined;
  const stored = await storedRelease(lab, group.release);
  if (!stored) return undefined;
  const source = knownSources(lab).get(stored.chart);
  return {
    chart: stored.chart,
    version: stored.version,
    ...(source ? { source } : {}),
    canChange: source !== undefined,
  };
}
