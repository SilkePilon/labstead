import type { NasLab } from './options.ts';

const LONGEST_MS = 8000;
const SUBSCRIPTION = 'subscription { dockerContainerStats { id cpuPercent memUsage } }';
const units: Record<string, number> = { B: 1, KB: 1e3, MB: 1e6, GB: 1e9, KIB: 2 ** 10, MIB: 2 ** 20, GIB: 2 ** 30 };

interface Stats {
  id: string;
  cpuPercent: number;
  memUsage: string;
}
interface Message {
  type: string;
  payload?: { data?: { dockerContainerStats?: Stats } };
}

export const usage = new Map<string, { cpu: number; memory?: number }>();

export const hostOf = (address: string) => /^(?:[a-z]+:\/\/)?(\[[^\]]+\]|[^:/]+)/i.exec(address.trim())?.[1] ?? '';

export function bytesOf(text: string): number | undefined {
  const [, number, unit] = /([\d.]+)\s*([KMG]?i?B)\b/i.exec(text) ?? [];
  const size = units[unit?.toUpperCase() ?? ''];
  return number && size ? Number(number) * size : undefined;
}

export async function measure(lab: NasLab, running: string[]): Promise<void> {
  const waiting = new Set(running);
  for (const id of usage.keys()) if (!waiting.has(id)) usage.delete(id);
  if (waiting.size === 0) return;
  const socket = await lab.socket('/graphql', { protocols: ['graphql-transport-ws'] });
  const timer = setTimeout(() => socket.close(), LONGEST_MS);
  const say = (message: object) => {
    socket.send(JSON.stringify(message)).catch((error: unknown) => lab.log('Use of containers', error));
  };
  try {
    say({ type: 'connection_init', payload: { 'x-api-key': lab.secret('key') } });
    for await (const part of socket) {
      const { type, payload } = JSON.parse(String(part)) as Message;
      if (type === 'connection_ack') say({ id: '1', type: 'subscribe', payload: { query: SUBSCRIPTION } });
      if (type === 'ping') say({ type: 'pong' });
      if (type === 'error' || type === 'complete') break;
      const stats = payload?.data?.dockerContainerStats;
      if (!stats) continue;
      const short = stats.id.slice(stats.id.indexOf(':') + 1);
      const id = running.find((one) => one.startsWith(short));
      if (!id) continue;
      usage.set(id, { cpu: stats.cpuPercent / 100, memory: bytesOf(stats.memUsage) });
      waiting.delete(id);
      if (waiting.size === 0) break;
    }
  } finally {
    clearTimeout(timer);
    socket.close();
  }
}
