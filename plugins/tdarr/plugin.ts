import { type Draft, definePlugin, HostError, issue, job, stat } from '@labstead/sdk';
import { type Any, listOf, many, pageAt, type Row } from '../_media/api.ts';
import { type Broken, issuesOf } from '../_media/broken.ts';
import { conversion, conversionWidget, queueOf, titleOfFile } from '../_media/convert.ts';

const GB = 1024 ** 3;
const NAMED = 3;
const SETTINGS = { collection: 'SettingsGlobalJSONDB', docID: 'globalsettings' };
const tables = { waiting: 1, failed: 3, checksWaiting: 4, checksFailed: 6 };

const ask = <T = Row>(lab: Any, path: string, data: Row) => lab.post<T>(`/api/v2/${path}`, { data });
const documentOf = (lab: Any, place: Row) => ask<Row | undefined>(lab, 'cruddb', { mode: 'getById', ...place });
const nodesOf = (lab: Any) => lab.get<Record<string, Row>>('/api/v2/get-nodes');
const countIn = (statistics: Row | undefined, table: number) => Number(statistics?.[`table${table}Count`]) || 0;
const bytesOf = (gigabytes: unknown) => (Number(gigabytes) > 0 ? Math.round(Number(gigabytes) * GB) : undefined);

const timeLeftOf = (text: unknown) => {
  const parts = /^(?:(\d+):)?(\d+):(\d+)$/.exec(String(text ?? '').trim());
  if (!parts) return undefined;
  const [hours = 0, minutes = 0, seconds = 0] = parts.slice(1).map((part) => Number(part ?? 0));
  return ((hours * 60 + minutes) * 60 + seconds) * 1000;
};

function conversionsOf(lab: Any, nodes: Record<string, Row>): Draft<typeof conversion>[] {
  const isAlone = Object.keys(nodes).length === 1;
  return Object.entries(nodes).flatMap(([nodeId, { nodeName, workers }]) =>
    (Object.entries(workers ?? {}) as [string, Row][])
      .filter(([, { file, idle }]) => file && !idle)
      .map(([workerId, worker]) => ({
        id: `${nodeId}/${workerId}`,
        name: titleOfFile(worker.file),
        link: pageAt(lab, '/'),
        state: 'running',
        type: /healthcheck/i.test(worker.workerType ?? '') ? 'check' : 'convert',
        progress: Math.min(100, Math.max(0, Number(worker.percentage) || 0)),
        timeLeft: timeLeftOf(worker.ETA),
        startedAt: Number(worker.job?.start) > 1e11 ? Number(worker.job.start) : undefined,
        step: worker.status || undefined,
        worker: isAlone ? workerId : `${workerId} on ${nodeName}`,
        speed: Number(worker.fps) > 0 ? Number(worker.fps) : undefined,
        size: bytesOf(worker.originalfileSizeInGbytes ?? worker.sourcefileSizeInGbytes),
        newSize: bytesOf(worker.estSize),
        cannot: ['pause', 'resume'],
      })),
  );
}

async function collectWork(lab: Any) {
  const [nodes, statistics, settings] = await Promise.all([
    nodesOf(lab),
    documentOf(lab, { collection: 'StatisticsJSONDB', docID: 'statistics' }),
    documentOf(lab, SETTINGS),
  ]);
  const conversions = conversionsOf(lab, nodes);
  const known = Object.values(nodes);
  const paused = settings?.pauseAllNodes === true || (known.length > 0 && known.every(({ nodePaused }) => nodePaused));
  const activeOf = (kind: string) => conversions.filter(({ type }) => type === kind).length;
  const link = pageAt(lab, '/');
  const queue = queueOf({
    waiting: countIn(statistics, tables.waiting),
    active: activeOf('convert'),
    failures: countIn(statistics, tables.failed),
    ...{ paused, link },
  });
  const checks = queueOf({
    name: 'Health check queue',
    waiting: countIn(statistics, tables.checksWaiting),
    active: activeOf('check'),
    failures: countIn(statistics, tables.checksFailed),
    ...{ paused, link },
  });
  return {
    conversion: conversions,
    job: [queue, { ...checks, id: 'checks', cannot: [...checks.cannot!, 'enable', 'disable'] }],
  };
}

async function failedIn(lab: Any, id: string, table: number, word: string, count: number): Promise<Broken> {
  const { array } = count
    ? await ask(lab, 'client/status-tables', {
        ...{ start: 0, pageSize: NAMED, filters: [], sorts: [] },
        opts: { table: `table${table}` },
      })
    : { array: [] };
  return {
    ...{ id, count, name: many(count, `failed ${word}`), reason: '', link: pageAt(lab, '/') },
    titles: listOf<Row>(array).map(({ _id, file }) => titleOfFile(_id ?? file)),
  };
}

async function collectTotals(lab: Any) {
  const statistics = await documentOf(lab, { collection: 'StatisticsJSONDB', docID: 'statistics' });
  const link = pageAt(lab, '/#/stats');
  const rows: [id: string, name: string, value: number, unit: string][] = [
    ['saved', 'Saved space', Math.round((Number(statistics?.sizeDiff) || 0) * 10) / 10, 'GB'],
    ['converted', 'Conversions', Number(statistics?.totalTranscodeCount) || 0, 'files'],
    ['files', 'Files', Number(statistics?.totalFileCount) || 0, 'files'],
  ];
  const failed = await Promise.all([
    failedIn(lab, 'failed', tables.failed, 'conversion', countIn(statistics, tables.failed)),
    failedIn(lab, 'checks', tables.checksFailed, 'health check', countIn(statistics, tables.checksFailed)),
  ]);
  return {
    stat: rows.map(
      ([id, name, value, unit], order): Draft<typeof stat> => ({ id, name, value, unit, order: order + 1, link }),
    ),
    issue: await issuesOf(lab, failed),
  };
}

async function setPaused(lab: Any, paused: boolean): Promise<void> {
  if (!paused) {
    const stopped = Object.entries(await nodesOf(lab)).filter(([, { nodePaused }]) => nodePaused);
    for (const [nodeID] of stopped) await ask(lab, 'update-node', { nodeID, nodeUpdates: { nodePaused: false } });
  }
  await ask(lab, 'cruddb', { ...SETTINGS, mode: 'update', obj: { pauseAllNodes: paused } });
  lab.refresh('work');
}

export default definePlugin({
  id: 'tdarr',
  name: 'Tdarr',
  what: 'Conversions, queues and saved space',
  about:
    'Shows which media files are converted on which node, the queues, saved space and failed files, and pauses it.',
  group: 'Media',
  logo: 'tdarr',
  provides: { conversion, job, stat, issue },
  finds: {
    images: ['ghcr.io/haveagitgat/tdarr', 'haveagitgat/tdarr'],
    charts: ['tdarr'],
    port: 8265,
    probe: { path: '/', contains: '<title>Tdarr</title>' },
    unlock: [{ field: 'key', env: 'seededApiKey' }],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8265' },
      key: { type: 'secret', label: 'API key', optional: true },
    },
    headers: { 'x-api-key': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Without a login in Tdarr, leave the key empty',
        'Otherwise open *Tools*, then *API Keys*',
        'Create a key and copy it',
      ],
      access: 'Everything in Tdarr',
      why: 'Tdarr has one kind of key',
      wide: true,
      open: { label: 'Open API keys', path: '/#/tools/api-keys' },
      docs: 'https://docs.tdarr.io/docs/api',
    },
    test: async (lab) => {
      const status = await lab.get<Row | string>('/api/v2/status').catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'missing') return undefined;
        throw error;
      });
      if (typeof status !== 'object' || !status?.version) throw new Error('There is no Tdarr at this address');
      await nodesOf(lab);
      return { version: status.version };
    },
  },
  widgets: [conversionWidget],
  collect: {
    work: { every: '10s', gives: ['conversion', 'job'], run: collectWork },
    totals: { every: '5m', gives: ['stat', 'issue'], run: collectTotals },
  },
  actions: {
    cancel: {
      on: 'conversion',
      run: async (lab, { item }) => {
        const [nodeID, workerID] = item.id.split('/');
        await ask(lab, 'cancel-worker-item', { nodeID, workerID, cause: 'user' });
        await lab.sleep('2s');
        lab.refresh('work');
      },
    },
    enable: { on: 'job', run: (lab) => setPaused(lab, false) },
    disable: { on: 'job', run: (lab) => setPaused(lab, true) },
  },
});
