import type { Any } from '../../_media/api.ts';

const HOUR = 3_600_000;
const MINUTE = 60_000;
const USUAL = 4 * HOUR;
const isAddress = /^(\d{1,3}(\.\d{1,3}){3}|[0-9a-f]*:[0-9a-f:.]+)$/i;

export async function block(lab: Any, { address, time = USUAL }: { address: string; time?: number }): Promise<void> {
  const value = address.trim();
  if (!isAddress.test(value)) throw new Error('This is not an IP address');
  const now = new Date().toISOString();
  const scenario = "manual 'blocked by hand'";
  const source = { scope: 'Ip', value };
  const decision = { ...source, origin: 'cscli', type: 'ban', scenario, duration: `${Math.ceil(time / MINUTE)}m` };
  await lab.post('/v1/alerts', [
    {
      scenario,
      scenario_hash: '',
      scenario_version: '',
      message: `${value} was blocked by hand`,
      events_count: 1,
      start_at: now,
      stop_at: now,
      capacity: 0,
      leakspeed: '0',
      simulated: false,
      events: [],
      remediation: true,
      source: { ...source, ip: value },
      decisions: [decision],
    },
  ]);
  lab.refresh('threats');
}

export async function unblock(lab: Any, id: string): Promise<void> {
  const at = id.indexOf(':');
  await lab.delete('/v1/decisions', { query: { scopes: id.slice(0, at), value: id.slice(at + 1) } });
  lab.refresh('threats');
}
