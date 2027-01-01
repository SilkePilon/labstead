import { HostError } from '@labstead/sdk';
import type { Any } from '../../_media/api.ts';
import { placesOf } from '../../_mesh/places.ts';

const MARK = '=====';
const HOUR = 3_600_000;
const script = `
command -v cscli >/dev/null || exit 1
cscli version 2>&1 | head -1
echo ${MARK}
cscli bouncers list -o json 2>/dev/null
echo ${MARK}
wget -T 5 -qO- http://127.0.0.1:6060/metrics 2>/dev/null | grep '^cs_active_decisions{'
exit 0
`;
const closed = new Set(['denied', 'missing', 'login']);

interface Bouncer {
  name: string;
  type?: string;
  version?: string;
  revoked?: boolean;
  last_pull?: string | null;
}

export async function readInside(lab: Any) {
  const [place] = (await placesOf(lab, /crowdsec/i)).filter(({ image }) => image);
  if (!place) return undefined;
  const { code, out } = await lab.run(place.id, 'sh', { input: script, timeout: '30s' }).catch((error: unknown) => {
    if (error instanceof HostError && closed.has(error.code)) return { code: 1, out: '' };
    throw error;
  });
  if (code !== 0) return undefined;
  const [version = '', bouncers = '', metrics = ''] = out.split(`${MARK}\n`);
  return {
    version: /v?(\d+\.\d+\.\d+)/.exec(version)?.[1],
    parts: partsOf((JSON.parse(bouncers.trim() || '[]') ?? []) as Bouncer[]),
    listed: listedOf(metrics),
  };
}

const partsOf = (bouncers: Bouncer[]) =>
  bouncers
    .filter(({ revoked }) => !revoked)
    .map(({ name, version, last_pull }) => {
      const seenAt = last_pull ? Date.parse(last_pull) : undefined;
      return {
        name,
        running: seenAt !== undefined && seenAt > Date.now() - HOUR,
        version: version || undefined,
        seenAt,
      };
    });

const shared = /origin="(CAPI|lists[^"]*)"/;
const listedOf = (metrics: string) => {
  const rows = metrics.split('\n').filter((row) => shared.test(row));
  return rows.length ? rows.reduce((sum, row) => sum + Number(row.slice(row.lastIndexOf(' '))), 0) : undefined;
};

export const problemOf = (parts: { running: boolean }[]) => {
  if (!parts.length) return 'No bouncer is connected';
  return parts.some(({ running }) => running) ? undefined : 'No bouncer answers';
};
