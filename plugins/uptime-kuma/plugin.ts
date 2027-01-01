import { certificate, check, definePlugin } from '@labstead/sdk';
import { readHistory } from './src/history.ts';
import { change, collectLive, follow, readVersion } from './src/live.ts';
import { collectMetrics, readMetrics, versionOf } from './src/metrics.ts';
import { fields, type KumaLab, wayOf } from './src/options.ts';
import { collectPage, readPage } from './src/page.ts';

const collectors = { session: collectLive, page: collectPage, metrics: collectMetrics };
const reading = ['pause', 'resume', 'history'];

const untilStopped = (lab: KumaLab) =>
  new Promise<void>((done) => {
    if (lab.signal.aborted) done();
    lab.signal.addEventListener('abort', () => done());
  });

async function test(lab: KumaLab) {
  const way = wayOf(lab);
  if (way === 'session') return { name: 'Uptime Kuma', version: await readVersion(lab) };
  if (way === 'metrics') return { name: 'Uptime Kuma', version: versionOf(await readMetrics(lab)), cannot: reading };
  const { config } = await readPage(lab);
  return { name: 'Uptime Kuma', about: config?.title, cannot: reading };
}

export default definePlugin({
  id: 'uptime-kuma',
  name: 'Uptime Kuma',
  what: 'Checks, response times and certificates',
  about: 'Shows the checks of Uptime Kuma with their response time and certificates, and pauses them.',
  group: 'Metrics',
  popular: 72,
  logo: 'uptime-kuma',
  provides: { check, certificate },
  finds: {
    images: ['louislam/uptime-kuma'],
    charts: ['uptime-kuma'],
    port: 3001,
    probe: { path: '/api/entry-page', contains: '"entryPage"' },
  },
  connect: {
    fields,
    basic: { user: '', password: '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open *Settings*, *API Keys* and select *Add API Key*',
        'Enter a name, select *Generate* and copy the key',
        'To pause checks too, enter the user and password instead',
        'A public status page needs no login, only its name',
      ],
      access: 'Read with a key, control with a password',
      open: { label: 'Open API keys', path: '/settings/api-keys' },
      docs: 'https://github.com/louislam/uptime-kuma/wiki/API-Keys',
    },
    test,
  },
  watch: (lab) => (wayOf(lab) === 'session' ? follow(lab) : untilStopped(lab)),
  collect: {
    checks: {
      every: '1m',
      gives: ['check', 'certificate'],
      run: async (lab) => ({ ...(await collectors[wayOf(lab)](lab)) }),
    },
  },
  actions: {
    pause: { on: 'check', run: (lab, { item }) => change(lab, item, 'pauseMonitor') },
    resume: { on: 'check', run: (lab, { item }) => change(lab, item, 'resumeMonitor') },
  },
  history: { on: ['check'], read: readHistory },
});
