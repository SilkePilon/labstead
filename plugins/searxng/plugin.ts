import { type Draft, definePlugin, issue, stat } from '@labstead/sdk';
import { openSince } from '../_daily/issues.ts';
import { type Any, many, pageAt, type Row } from '../_media/api.ts';

const ALWAYS = 100;
const NAMED = 4;

interface Config {
  engines?: { name: string; enabled: boolean }[];
  instance_name?: string;
  version?: string;
}

const readConfig = (lab: Any) => lab.get<Config>('/config');

const failsAlways = (errors: Row[]) =>
  errors.filter(({ secondary }) => !secondary).reduce((sum, { percentage }) => sum + Number(percentage), 0) >= ALWAYS;

async function collectEngines(lab: Any) {
  const [{ engines = [] }, errors] = await Promise.all([
    readConfig(lab),
    lab.get<Record<string, Row[]>>('/stats/errors', { ok: [404] }),
  ]);
  const failing = Object.entries(typeof errors === 'object' ? errors : {})
    .filter(([, list]) => Array.isArray(list) && failsAlways(list))
    .map(([name]) => name)
    .sort();
  const link = pageAt(lab, '/stats');
  const counts: Draft<typeof stat>[] = [
    {
      id: 'engines',
      name: 'Engines',
      value: engines.filter(({ enabled }) => enabled).length,
      unit: 'engines',
      order: 1,
      link,
    },
    { id: 'failing', name: 'Failing engines', value: failing.length, unit: 'engines', order: 2, link },
  ];
  const isOver = failing.length > Number(lab.settings.allowed);
  const rest = failing.length - NAMED;
  return {
    stat: counts,
    issue: await openSince(
      lab,
      isOver
        ? [
            {
              id: 'engines',
              name: many(failing.length, 'search engine fails', 'search engines fail'),
              why: `${failing.slice(0, NAMED).join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`,
              level: 'look',
              count: failing.length,
              link,
            },
          ]
        : [],
    ),
  };
}

export default definePlugin({
  id: 'searxng',
  name: 'SearXNG',
  what: 'Search engines that fail',
  about: 'Shows how many search engines are on and which ones always fail. Never reads what people search for.',
  group: 'Other',
  popular: 59,
  logo: 'searxng',
  provides: { stat, issue },
  finds: {
    images: ['searxng/searxng', 'ghcr.io/searxng/searxng'],
    charts: ['searxng'],
    port: 8080,
    probe: { path: '/config', contains: '"instance_name"' },
  },
  connect: {
    fields: { address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' } },
    test: async (lab) => {
      const { engines, version } = await readConfig(lab);
      if (!engines) throw new Error('There is no SearXNG at this address');
      return { version: version?.replace(/\+.*$/, '') };
    },
  },
  settings: {
    allowed: {
      type: 'count',
      label: 'Engines that may fail',
      what: 'With more than this, it shows under Needs attention',
      default: 2,
      min: 0,
      max: 100,
    },
  },
  collect: {
    engines: { every: '15m', gives: ['stat', 'issue'], run: collectEngines },
  },
});
