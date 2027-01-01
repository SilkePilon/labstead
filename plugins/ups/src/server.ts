import { HostError } from '@labstead/sdk';
import { readStatus } from './apcupsd.ts';
import { testNut } from './nut.ts';
import type { UpsLab } from './options.ts';

const NUT = 3493;
const APCUPSD = 3551;

export interface Server {
  type: 'nut' | 'apcupsd';
  place: string;
}

function placeOf(address: string): { host: string; port?: number } {
  const bare = address
    .trim()
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/\/.*$/, '');
  const [, host = bare, port] = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(bare) ?? [];
  return {
    host: host.includes(':') && !host.startsWith('[') ? `[${host}]` : host,
    ...(port ? { port: Number(port) } : {}),
  };
}

let found: { address: string; server: Server } | undefined;

const answers = (work: Promise<unknown>) =>
  work.then(
    () => true,
    (error: unknown) => {
      if (error instanceof HostError && ['refused', 'answer', 'timeout'].includes(error.code)) return false;
      throw error;
    },
  );

export async function findServer(lab: UpsLab): Promise<Server> {
  const { address } = lab.config;
  if (found?.address === address) return found.server;
  const { host, port } = placeOf(address);
  const nut: Server = { type: 'nut', place: `${host}:${port ?? NUT}` };
  const apcupsd: Server = { type: 'apcupsd', place: `${host}:${port ?? APCUPSD}` };
  const order = port === APCUPSD ? [apcupsd, nut] : [nut, apcupsd];
  for (const server of order) {
    const works = server.type === 'nut' ? testNut(lab, server.place) : readStatus(lab, server.place);
    if (!(await answers(works))) continue;
    found = { address, server };
    return server;
  }
  throw new HostError('refused', 'No NUT or apcupsd server answers there. It has to listen on the network');
}
