import type { Draft, internet } from '@labstead/sdk';
import { momentOf, numberOf, startOf } from '../../_lan/device.ts';
import { command, type Row, read, type UnifiLab } from './api.ts';

const MEGABIT = 125_000;
const part = (health: Row[], name: string): Row => health.find(({ subsystem }) => subsystem === name) ?? {};
const speed = (megabits: unknown) => {
  const value = numberOf(megabits);
  return value ? value * MEGABIT : undefined;
};

export function internetOf(health: Row[]): Draft<typeof internet>[] {
  const [wan, www] = [part(health, 'wan'), part(health, 'www')];
  if (!wan.num_gw) return [];
  const isUp = www.status !== 'error' && wan.num_disconnected !== wan.num_gw;
  const testedAt = momentOf(www.speedtest_lastrun);
  return [
    {
      id: 'internet',
      name: 'Internet',
      state: isUp ? 'online' : 'offline',
      since: isUp ? startOf(www.uptime) : undefined,
      latency: isUp ? numberOf(www.latency) : undefined,
      download: numberOf(wan['rx_bytes-r']),
      upload: numberOf(wan['tx_bytes-r']),
      publicIp: wan.wan_ip || undefined,
      provider: wan.isp_name || wan.isp_organization || undefined,
      testedAt,
      testDownload: testedAt && speed(www.xput_down),
      testUpload: testedAt && speed(www.xput_up),
    },
  ];
}
export const collectInternet = async (lab: UnifiLab) => ({ internet: internetOf(await read(lab, 'stat/health')) });

const TRIES = 50;
export async function testSpeed(lab: UnifiLab): Promise<void> {
  const lastRun = async () => numberOf(part(await read(lab, 'stat/health'), 'www').speedtest_lastrun) ?? 0;
  const before = await lastRun();
  await command(lab, 'devmgr/speedtest', {});
  lab.step('Testing…');
  for (let tries = 0; tries < TRIES; tries++) {
    if ((await lastRun()) > before) {
      lab.refresh('internet');
      return;
    }
    await lab.sleep('3s');
  }
  throw new Error('The speed test did not end');
}
