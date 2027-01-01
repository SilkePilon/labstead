import { readFile } from 'node:fs/promises';

const reserve = 1024;

export async function needMemory(part: string, megabytes: number): Promise<void> {
  const text = await readFile('/proc/meminfo', 'utf8');
  const available = Math.round(Number(text.match(/MemAvailable:\s+(\d+)/)![1]) / 1024);
  if (available >= megabytes + reserve) return;
  throw new Error(
    `${part} needs ${megabytes} MB and ${reserve} MB must stay free, but only ${available} MB is available. Stop something first`,
  );
}
