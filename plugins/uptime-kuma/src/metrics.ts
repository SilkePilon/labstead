import { HostError } from '@labstead/sdk';
import { type Sample, samplesOf } from '../../_checks/metrics.ts';
import { endOf, hostOf } from '../../_checks/values.ts';
import { type KumaLab, linkOf } from './options.ts';
import { type Certificate, type Found, resultOf, targetOf, typeOf } from './shape.ts';

export async function readMetrics(lab: KumaLab): Promise<Sample[]> {
  const text = await lab.get<unknown>('/metrics').catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'login')
      throw new HostError('login', 'The API key is wrong. A user with password or a status page works too');
    throw error;
  });
  const samples = typeof text === 'string' ? samplesOf(text) : [];
  if (!samples.length) throw new Error('There is no Uptime Kuma at this address');
  return samples;
}
export const versionOf = (samples: Sample[]) => samples.find(({ name }) => name === 'app_version')?.labels.version;

const keyOf = ({ labels }: Sample) =>
  labels.monitor_id ??
  [labels.monitor_name, labels.monitor_type, labels.monitor_url, labels.monitor_hostname].join(' ');

export async function collectMetrics(lab: KumaLab): Promise<Found> {
  const samples = await readMetrics(lab);
  const valuesOf = (wanted: string) =>
    new Map(samples.filter(({ name }) => name === wanted).map((sample) => [keyOf(sample), sample.value]));
  const pings = valuesOf('monitor_response_time');
  const days = valuesOf('monitor_cert_days_remaining');
  const monitors = samples.filter(({ name, labels }) => name === 'monitor_status' && labels.monitor_type !== 'group');
  const certificates: Certificate[] = [];
  const checks = monitors.map((sample) => {
    const { monitor_id: number, monitor_name: name = '', monitor_type: type } = sample.labels;
    const id = keyOf(sample);
    const target = targetOf({
      type,
      url: sample.labels.monitor_url,
      hostname: sample.labels.monitor_hostname,
      port: sample.labels.monitor_port,
    });
    const link = linkOf(lab, number ? `dashboard/${number}` : 'dashboard');
    const left = days.get(id);
    const host = hostOf(target);
    if (left !== undefined && host) certificates.push({ id, name: host, hosts: [host], expiresAt: endOf(left), link });
    return { id, name, link, type: typeOf(type), target, ...resultOf({ status: sample.value, ping: pings.get(id) }) };
  });
  return { check: checks, certificate: certificates };
}
