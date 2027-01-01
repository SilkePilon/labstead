import { address, HostError, type LabOf, text } from '@labstead/sdk';
import { placesOf } from '../../_mesh/places.ts';
import type { Config } from './config.ts';

export const fields = {
  address: address({
    optional: true,
    label: 'Admin address',
    example: 'http://192.0.2.10:2019',
    what: 'Only when the admin API is open in the network',
  }),
  place: text({
    optional: true,
    label: 'Container or machine',
    what: 'Found automatically when left out',
  }),
};
export type CaddyLab = LabOf<typeof fields, Record<never, never>>;
export interface Answer {
  config: Config;
  metrics: string;
  version?: string;
}

const MARK = '=====';
const NONE = 7;
const KEPT = '^caddy_(http_request_duration_seconds_count|reverse_proxy_upstreams_healthy)';
const script = `
base=http://127.0.0.1:2019
if command -v curl >/dev/null 2>&1; then get() { curl -fsS -m 8 "$base$1"; }
elif command -v wget >/dev/null 2>&1; then get() { wget -T 8 -qO- "$base$1"; }
else exit ${NONE}; fi
get /config/ || exit 1
echo; echo ${MARK}
get /metrics | grep -E '${KEPT}'
echo ${MARK}
caddy version 2>/dev/null
exit 0
`;
let known: string | undefined;

async function askPlace(lab: CaddyLab, id: string): Promise<Answer | undefined> {
  const { code, out } = await lab.run(id, 'sh', { input: script, timeout: '30s' });
  if (code !== 0) return undefined;
  const [config = '', metrics = '', version = ''] = out.split(MARK);
  return {
    config: (JSON.parse(config) ?? {}) as Config,
    metrics,
    version: version.match(/v?(\d+\.\d+\.\d+\S*)/)?.[1],
  };
}

async function askInside(lab: CaddyLab): Promise<Answer> {
  if (known) {
    const answer = await askPlace(lab, known).catch(() => undefined);
    if (answer) return answer;
    known = undefined;
  }
  let fault: unknown;
  for (const { id } of await placesOf(lab, /caddy/i)) {
    const answer = await askPlace(lab, id).catch((error: unknown) => {
      fault = error;
      return undefined;
    });
    if (!answer) continue;
    known = id;
    return answer;
  }
  throw fault instanceof HostError
    ? fault
    : new Error('No connected container or machine has a Caddy with its admin API on');
}

async function askAddress(lab: CaddyLab): Promise<Answer> {
  const [config, metrics] = await Promise.all([
    lab.get<Config | string | null>('/config/').catch((error: unknown) => {
      if (error instanceof HostError && error.code === 'denied')
        throw new Error('Caddy refuses this address. Add it to *origins* of the admin option');
      throw error;
    }),
    lab.get<unknown>('/metrics').catch(() => ''),
  ]);
  if (typeof config === 'string') throw new Error('There is no admin API of Caddy at this address');
  return { config: config ?? {}, metrics: typeof metrics === 'string' ? metrics : '' };
}

export const read = (lab: CaddyLab) => (lab.config.address ? askAddress(lab) : askInside(lab));
