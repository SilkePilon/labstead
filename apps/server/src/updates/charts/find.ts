import type { Gate } from '../registry/gate.ts';

interface Found {
  name: string;
  app_version?: string;
  stars?: number;
  official?: boolean;
  repository: { name: string; url: string; official?: boolean; verified_publisher?: boolean };
}
interface Details {
  available_versions?: { version: string }[];
}

const base = 'https://artifacthub.io/api/v1/packages';
const trust = ({ official, stars = 0, repository }: Found) =>
  Number(official || repository.official) * 1e6 + Number(repository.verified_publisher) * 1e4 + stars;

export const createChartFinder = (gate: Gate) => async (name: string, version: string) => {
  const query = new URLSearchParams({ ts_query_web: name, kind: '0', limit: '30' });
  const found = await gate.ask(`${base}/search?${query}`, { ok: [404] });
  if (found.status === 404) return undefined;
  const { packages = [] } = found.json<{ packages?: Found[] }>();
  const same = packages.filter((found) => found.name === name).sort((a, b) => trust(b) - trust(a));
  for (const { repository } of same.slice(0, 5)) {
    const reply = await gate.ask(`${base}/helm/${repository.name}/${name}`, { ok: [404] });
    if (reply.status === 404) continue;
    if (
      reply
        .json<Details>()
        .available_versions?.some((one) => one.version.replace(/^v/, '') === version.replace(/^v/, ''))
    )
      return repository.url;
  }
  return undefined;
};
