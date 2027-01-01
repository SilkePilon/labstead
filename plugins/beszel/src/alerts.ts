import type { Draft, issue } from '@labstead/sdk';
import { type Any, pageAt, timeOf } from '../../_media/api.ts';
import { readRecords } from './api.ts';
import { readSystems } from './machines.ts';

interface Alert {
  id: string;
  system: string;
  name: string;
  value?: number;
  min?: number;
  triggered?: boolean;
  updated: string;
}
type Words = [title: string, unit?: string, way?: 'Below'];

const SAME_AS_OFFLINE = 'Status';
const words: Record<string, Words> = {
  CPU: ['Processor', '%'],
  Memory: ['Memory', '%'],
  Disk: ['Disk', '%'],
  Inodes: ['Number of files', '%'],
  Temperature: ['Temperature', ' °C'],
  Bandwidth: ['Network', ' MB/s'],
  GPU: ['Graphics card', '%'],
  LoadAvg1: ['Load'],
  LoadAvg5: ['Load of 5 minutes'],
  LoadAvg15: ['Load of 15 minutes'],
  Battery: ['Battery', '%', 'Below'],
  CPUIOWait: ['Waiting for disks', '%'],
  CPUSteal: ['Processor taken by other machines', '%'],
};
const plain: Record<string, string> = {
  ContainerHealth: 'A container is not healthy',
  SystemdFailed: 'A service failed',
  NetworkMonitorLoss: 'A network check fails',
};
const spaced = (name: string) =>
  name.replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => `${a} ${b.toLowerCase()}`);

export async function collectAlerts(lab: Any): Promise<{ issue: Draft<typeof issue>[] }> {
  const raised = (await readRecords<Alert>(lab, 'alerts', { filter: 'triggered=true' })).filter(
    ({ name }) => name !== SAME_AS_OFFLINE,
  );
  if (raised.length === 0) return { issue: [] };
  const names = new Map((await readSystems(lab)).map(({ id, name }) => [id, name]));
  return {
    issue: raised.map(({ id, system, name, value, updated }) => {
      const [title, unit = '', way = 'Above'] = words[name] ?? [];
      return {
        id,
        name: title
          ? `${title} of ${names.get(system) ?? system}`
          : `${plain[name] ?? spaced(name)} on ${names.get(system) ?? system}`,
        why: title && value !== undefined ? `${way} ${value}${unit}` : undefined,
        level: 'look' as const,
        since: timeOf(updated.replace(' ', 'T')) ?? Date.now(),
        machine: system,
        link: pageAt(lab, `/system/${encodeURIComponent(system)}`),
      };
    }),
  };
}
