import { type Draft, definePlugin, folder, HttpError, issue, stat } from '@labstead/sdk';
import { type Any, pageAt, sumOf, timeOf } from '../_media/api.ts';

interface Source {
  name: string;
  status: 'ready' | 'indexing' | 'unavailable';
  numFiles: number;
  lastScanned: string;
  used: number;
  usedAlt: number;
  total: number;
}

const GB = 1e9;
const SINCE = 'since';

const readSources = async (lab: Any): Promise<Source[]> => {
  const sources = await lab.get<Record<string, Source>>('/api/settings/sources').catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 404)
      throw new Error('This version is too old, 2.0 or newer is needed');
    throw error;
  });
  if (!sources || typeof sources !== 'object') throw new Error('There is no FileBrowser Quantum at this address');
  return Object.values(sources);
};

const freeOf = (sources: Source[]) => {
  const disks = new Map(sources.map(({ total, usedAlt }) => [`${total} ${Math.round(usedAlt / GB)}`, total - usedAlt]));
  return sumOf([...disks.values()]);
};

const sourceLink = (lab: Any, name: string) => pageAt(lab, `/files/${encodeURIComponent(name)}/`);

async function sinceOf(lab: Any, names: string[]) {
  const before = (await lab.keep.get<Record<string, number>>(SINCE)) ?? {};
  const since = Object.fromEntries(names.map((name) => [name, before[name] ?? Date.now()]));
  if (Object.keys(since).join() !== Object.keys(before).join()) await lab.keep.set(SINCE, since);
  return since;
}

async function collect(lab: Any) {
  const sources = await readSources(lab);
  const ready = sources.filter(({ status }) => status !== 'unavailable');
  const lost = sources.filter(({ status }) => status === 'unavailable');
  const since = await sinceOf(
    lab,
    lost.map(({ name }) => name),
  );
  const link = pageAt(lab, '/');
  const stats: Draft<typeof stat>[] = [
    { id: 'files', name: 'Files', value: sumOf(ready.map(({ numFiles }) => numFiles)), unit: 'files', order: 1, link },
    { id: 'free', name: 'Free space', value: Math.round(freeOf(ready) / GB), unit: 'GB', order: 2, link },
  ];
  const folders: Draft<typeof folder>[] = ready.map(({ name, used, numFiles, lastScanned }) => ({
    id: name,
    name,
    type: 'files',
    size: used,
    items: numFiles,
    scannedAt: timeOf(lastScanned),
    largest: [],
    link: sourceLink(lab, name),
  }));
  const issues: Draft<typeof issue>[] = lost.map(({ name }) => ({
    id: `lost-${name}`,
    name: `${name} is missing in FileBrowser`,
    level: 'look',
    why: 'The folder of this source cannot be read',
    since: since[name]!,
    link,
  }));
  return { stat: stats, folder: folders, issue: issues };
}

export default definePlugin({
  id: 'filebrowser-quantum',
  name: 'FileBrowser Quantum',
  what: 'Sources, files and free space',
  about:
    'Shows the size and number of files of every source, and sources that are missing. Never shows names of files.',
  group: 'Files',
  popular: 36,
  logo: 'filebrowser-quantum',
  provides: { stat, folder, issue },
  finds: {
    images: ['ghcr.io/gtsteffaniak/filebrowser', 'gtstef/filebrowser'],
    charts: ['filebrowser-quantum'],
    port: 80,
    probe: { path: '/', contains: 'FileBrowser Quantum' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      token: { type: 'secret', label: 'API token' },
    },
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create API token',
      steps: [
        'Open *Settings*, then *API Tokens*. The account needs the permission for it',
        'Select *New*, enter a name, and a long time at *Token Duration*',
        'Choose *Customize Token* with only *API*, then create and copy it',
      ],
      access: 'The sources of the account',
      open: { label: 'Open API tokens', path: '/settings#api-main' },
      docs: 'https://filebrowserquantum.com/en/docs/reference/api-tokens/',
    },
    test: async (lab) => {
      const sources = await readSources(lab);
      return { about: sources.length === 1 ? '1 source' : `${sources.length} sources` };
    },
  },
  collect: { sources: { every: '5m', gives: ['stat', 'folder', 'issue'], run: collect } },
});
