import { type Draft, definePlugin, HostError, issue, job, stat } from '@labstead/sdk';
import { type Any, DAY, listOf, MINUTE, many, pageAt, type Row } from '../_media/api.ts';
import { issuesOf } from '../_media/broken.ts';
import { conversion, conversionWidget, queueOf, titleOfFile } from '../_media/convert.ts';

const API = '/unmanic/api/v2';
const RECENT = 7 * DAY;
const SCAN = 'scan';
const dashboard = (lab: Any) => pageAt(lab, '/unmanic/ui/dashboard/');
const ask = (lab: Any, path: string, body: Row = {}) => lab.post<Row>(`${API}${path}`, body);
const workersOf = async (lab: Any) => listOf<Row>((await lab.get<Row>(`${API}/workers/status`)).workers_status);

async function collectWork(lab: Any) {
  const [workers, pending] = await Promise.all([workersOf(lab), ask(lab, '/pending/tasks', { start: 0, length: 1 })]);
  const busy = workers.filter(({ idle, current_file: file }) => !idle && file);
  const conversions = busy.map((worker): Draft<typeof conversion> => {
    const progress = Number(worker.subprocess?.percent);
    const running = (Object.values(worker.runners_info ?? {}) as Row[]).find(({ status }) => status === 'in_progress');
    return {
      id: String(worker.id),
      name: titleOfFile(worker.current_file),
      link: dashboard(lab),
      state: worker.paused ? 'paused' : 'running',
      progress: progress >= 0 ? Math.min(100, progress) : undefined,
      startedAt: Number(worker.start_time) > 0 ? Math.round(Number(worker.start_time) * 1000) : undefined,
      step: running?.name || undefined,
      worker: worker.name || undefined,
      cannot: [worker.paused ? 'pause' : 'resume'],
    };
  });
  const queue = queueOf({
    waiting: Number(pending.recordsFiltered) || 0,
    active: busy.filter(({ paused }) => !paused).length,
    paused: workers.length > 0 && workers.every(({ paused }) => paused),
    link: dashboard(lab),
  });
  return { conversion: conversions, job: [queue] };
}

async function collectScan(lab: Any): Promise<Draft<typeof job>[]> {
  const [{ settings = {} }, status] = await Promise.all([
    lab.get<Row>(`${API}/settings/read`),
    lab.get<Row>(`${API}/pending/rescan/status`).catch((error: unknown) => {
      if (error instanceof HostError && error.code === 'missing') return {} as Row;
      throw error;
    }),
  ]);
  const isRunning = status.state !== undefined && status.state !== 'idle';
  const isOn = settings.enable_library_scanner === true;
  return [
    {
      ...{ id: SCAN, name: 'Scan libraries', enabled: isOn, state: isRunning ? 'running' : 'scheduled' },
      every: isOn ? Number(settings.schedule_full_scan_minutes) * MINUTE || undefined : undefined,
      link: dashboard(lab),
      cannot: isRunning ? ['run', 'enable', 'disable', 'stop'] : ['enable', 'disable', 'stop'],
    },
  ];
}

async function collectHistory(lab: Any) {
  const [all, failed] = await Promise.all([
    ask(lab, '/history/tasks', { start: 0, length: 1 }),
    ask(lab, '/history/tasks', { start: 0, length: 50, status: 'failed' }),
  ]);
  const recent = listOf<Row>(failed.results).filter(
    ({ finish_time: at }) => Date.now() - (Number(at) || 0) * 1000 < RECENT,
  );
  const converted: Draft<typeof stat> = {
    ...{ id: 'converted', name: 'Converted', unit: 'files', order: 1, link: dashboard(lab) },
    value: Number(all.successCount) || 0,
  };
  const issues = await issuesOf(lab, [
    {
      ...{ id: 'failed', name: many(recent.length, 'failed conversion'), count: recent.length, reason: '' },
      titles: recent.map(({ task_label: label }) => titleOfFile(label)),
      link: dashboard(lab),
    },
  ]);
  return { stat: [converted], issue: issues };
}

async function setPaused(lab: Any, paused: boolean): Promise<void> {
  await ask(lab, `/workers/worker/${paused ? 'pause' : 'resume'}/all`);
  lab.refresh('work');
}

export default definePlugin({
  id: 'unmanic',
  name: 'Unmanic',
  what: 'Files that are converted, queue, failures',
  about: 'Shows which media files are converted, with their progress, the queue and failed files, and pauses the work.',
  group: 'Media',
  logo: 'unmanic',
  provides: { conversion, job, stat, issue },
  finds: {
    images: ['ghcr.io/unmanic/unmanic', 'josh5/unmanic'],
    charts: ['unmanic'],
    port: 8888,
    path: '/',
    probe: { path: '/unmanic/ui/dashboard/', contains: '<title>Unmanic</title>' },
  },
  connect: {
    fields: { address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8888' } },
    test: async (lab) => {
      const found = await lab.get<Row | string>(`${API}/version/read`).catch((error: unknown) => {
        if (error instanceof HostError && error.code === 'missing') return undefined;
        throw error;
      });
      if (typeof found !== 'object' || !found?.version) throw new Error('There is no Unmanic at this address');
      return { version: String(found.version).replace(/~.*$/, '') };
    },
  },
  widgets: [conversionWidget],
  collect: {
    work: { every: '10s', gives: ['conversion', 'job'], run: collectWork },
    scan: { every: '5m', gives: ['job'], run: async (lab) => ({ job: await collectScan(lab) }) },
    history: { every: '5m', gives: ['stat', 'issue'], run: collectHistory },
  },
  actions: {
    pause: {
      on: 'conversion',
      run: async (lab, { item }) => {
        await ask(lab, '/workers/worker/pause', { worker_id: item.id });
        lab.refresh('work');
      },
    },
    resume: {
      on: 'conversion',
      run: async (lab, { item }) => {
        await ask(lab, '/workers/worker/resume', { worker_id: item.id });
        lab.refresh('work');
      },
    },
    cancel: {
      on: 'conversion',
      run: async (lab, { item }) => {
        await lab.delete(`${API}/workers/worker/terminate`, { json: { worker_id: item.id } });
        lab.refresh('work');
        lab.refresh('history');
      },
    },
    enable: { on: 'job', run: (lab) => setPaused(lab, false) },
    disable: { on: 'job', run: (lab) => setPaused(lab, true) },
    run: {
      on: 'job',
      run: async (lab) => {
        await ask(lab, '/pending/rescan');
        lab.refresh('scan');
      },
    },
  },
});
