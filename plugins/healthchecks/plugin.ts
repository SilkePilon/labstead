import { address, type Draft, definePlugin, HostError, job, type LabOf, secret } from '@labstead/sdk';

const fields = {
  address: address({ optional: false, label: 'Address', example: 'https://healthchecks.io' }),
  key: secret({ optional: false, label: 'API key' }),
};
type HealthLab = LabOf<typeof fields, Record<never, never>>;
interface Check {
  uuid?: string;
  unique_key?: string;
  name: string;
  slug?: string;
  status: string;
  started: boolean;
  last_ping: string | null;
  next_ping: string | null;
  timeout?: number;
  schedule?: string;
  tz?: string;
  last_duration?: number;
}

const API = '/api/v3/checks/';
const states: Record<string, Draft<typeof job>['state']> = {
  new: 'scheduled',
  paused: 'scheduled',
  up: 'succeeded',
  grace: 'succeeded',
  down: 'failed',
};
const problems: Record<string, string> = {
  down: 'It reported a failure, or nothing in time',
  grace: 'Late',
};

const timeOf = (text: string | null) => (text ? Date.parse(text) : undefined);
const seconds = (value: number | undefined) => (value === undefined ? undefined : value * 1000);

async function readChecks(lab: HealthLab): Promise<Check[]> {
  const answer = await lab.get<{ checks?: Check[] } | string>(API).catch((error: unknown) => {
    if (error instanceof HostError && error.code === 'missing')
      throw new Error('There is no Healthchecks here, or its version is older than 3.0');
    throw error;
  });
  if (typeof answer === 'string' || !Array.isArray(answer?.checks))
    throw new Error('There is no Healthchecks at this address');
  return answer.checks;
}

const jobOf = (check: Check, base: string): Draft<typeof job> => ({
  id: check.uuid ?? check.unique_key!,
  name: check.name || check.slug || 'Unnamed check',
  link: new URL(check.uuid ? `checks/${check.uuid}/details/` : '', `${base.replace(/\/+$/, '')}/`).href,
  state: check.started && check.status !== 'down' ? 'running' : (states[check.status] ?? 'scheduled'),
  enabled: check.status !== 'paused',
  every: check.schedule ? undefined : seconds(check.timeout),
  schedule: check.schedule,
  nextAt: check.status === 'paused' || check.started ? undefined : timeOf(check.next_ping),
  lastAt: timeOf(check.last_ping),
  took: seconds(check.last_duration),
  problem: problems[check.status],
  cannot: [check.status === 'paused' ? 'disable' : 'enable'],
});

async function change(lab: HealthLab, { id }: { id: string }, way: 'pause' | 'resume'): Promise<void> {
  await lab.post(`${API}${encodeURIComponent(id)}/${way}`);
  lab.refresh('checks');
}

export default definePlugin({
  id: 'healthchecks',
  name: 'Healthchecks',
  what: 'Scheduled jobs that report here',
  about: 'Shows if scheduled jobs reported in time, when the next one is expected, and pauses them.',
  group: 'Metrics',
  popular: 45,
  logo: 'healthchecks',
  provides: { job },
  finds: {
    images: ['healthchecks/healthchecks', 'linuxserver/healthchecks'],
    charts: ['healthchecks'],
    port: 8000,
    probe: { path: API, status: [401], contains: 'missing api key' },
  },
  connect: {
    fields,
    headers: { 'X-Api-Key': '{key}' },
    guide: {
      get: 'Create API key',
      steps: [
        'Open the project and select *Settings*',
        'Under *API Access*, create the *API key (read-only)*',
        'Create the normal *API key* instead to pause jobs here',
      ],
      access: 'Read only, or all of one project',
      docs: 'https://healthchecks.io/docs/api/',
    },
    test: async (lab) => {
      const checks = await readChecks(lab);
      const isReadOnly = checks.length > 0 && checks.every(({ uuid }) => uuid === undefined);
      return {
        name: 'Healthchecks',
        about: `${checks.length} ${checks.length === 1 ? 'job' : 'jobs'}`,
        cannot: isReadOnly ? ['enable', 'disable'] : [],
      };
    },
  },
  collect: {
    checks: {
      every: '1m',
      gives: ['job'],
      run: async (lab) => ({ job: (await readChecks(lab)).map((check) => jobOf(check, lab.config.address)) }),
    },
  },
  actions: {
    enable: { on: 'job', run: (lab, { item }) => change(lab, item, 'resume') },
    disable: { on: 'job', run: (lab, { item }) => change(lab, item, 'pause') },
  },
});
