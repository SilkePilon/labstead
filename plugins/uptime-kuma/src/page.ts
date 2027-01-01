import { HostError } from '@labstead/sdk';
import { endOf, hostOf } from '../../_checks/values.ts';
import { type KumaLab, linkOf, slugOf } from './options.ts';
import { type Beat, type Certificate, type Found, resultOf, sinceOf, targetOf, typeOf } from './shape.ts';

interface PageMonitor {
  id: number;
  name: string;
  type?: string;
  url?: string;
  certExpiryDaysRemaining?: number | '';
}
interface Page {
  config?: { title?: string };
  publicGroupList?: { monitorList: PageMonitor[] }[];
}

export async function readPage(lab: KumaLab): Promise<Page> {
  const slug = slugOf(lab.config.page!);
  const page = await lab.get<Page>(`/api/status-page/${encodeURIComponent(slug)}`).catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'missing') throw new Error(`There is no status page "${slug}"`);
    throw error;
  });
  if (!page?.publicGroupList) throw new Error('There is no Uptime Kuma at this address');
  return page;
}

export async function collectPage(lab: KumaLab): Promise<Found> {
  const slug = slugOf(lab.config.page!);
  const [{ publicGroupList }, { heartbeatList }] = await Promise.all([
    readPage(lab),
    lab.get<{ heartbeatList: Record<string, Beat[]> }>(`/api/status-page/heartbeat/${encodeURIComponent(slug)}`),
  ]);
  const monitors = new Map(publicGroupList!.flatMap(({ monitorList }) => monitorList).map((one) => [one.id, one]));
  const link = linkOf(lab, `status/${slug}`);
  const certificates: Certificate[] = [];
  const checks = [...monitors.values()].flatMap(({ id, name, type, url, certExpiryDaysRemaining: days }) => {
    const beats = heartbeatList[id] ?? [];
    const last = beats.at(-1);
    if (type === 'group' || !last) return [];
    const target = targetOf({ type, url });
    if (typeof days === 'number') {
      const host = hostOf(target);
      certificates.push({
        id: String(id),
        name: host ?? name,
        hosts: host ? [host] : [],
        expiresAt: endOf(days),
        link,
      });
    }
    return [{ id: String(id), name, link, type: typeOf(type), target, since: sinceOf(beats), ...resultOf(last) }];
  });
  return { check: checks, certificate: certificates };
}
