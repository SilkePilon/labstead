import { HostError } from '@labstead/sdk';
import type { Any } from '../../_media/api.ts';
import { placesOf } from '../../_mesh/places.ts';

export const METRICS = 9959;
const MARK = '=====';
const script = `
authelia --version 2>/dev/null
echo ${MARK}
wget -T 5 -qO- http://127.0.0.1:${METRICS}/metrics 2>/dev/null | grep '^authelia_' | grep -v _bucket
echo ${MARK}
for file in $(echo "\${X_AUTHELIA_CONFIG:-/config/configuration.yml}" | tr ',' ' '); do
  [ -f "$file" ] && sed -n '/^access_control:/,/^[^ #-]/{/^access_control:/p;/^[ #-]/p;}' "$file"
done
exit 0
`;

export interface Inside {
  version?: string;
  metrics: string;
  rules: string;
}

const asked = new Set(['denied', 'missing', 'login']);

export async function readInside(lab: Any): Promise<Inside | undefined> {
  const [place] = (await placesOf(lab, /authelia/i)).filter(({ image }) => image);
  if (!place) return undefined;
  try {
    const { out } = await lab.run(place.id, 'sh', { input: script, timeout: '20s' });
    const [version = '', metrics = '', rules = ''] = out.split(`${MARK}\n`);
    return { version: /v(\d+\.\d+\.\d+)/.exec(version)?.[1], metrics, rules };
  } catch (error) {
    if (error instanceof HostError && asked.has(error.code)) return undefined;
    throw error;
  }
}
