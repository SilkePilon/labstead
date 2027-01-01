import { check, definePlugin, HostError } from '@labstead/sdk';
import type { Any } from '../_notify/message.ts';
import { applyCall, intervals, lengthOf, readCall, readJob, saveJob, stateOf } from './src/calls.ts';

const nameOf = ({ config }: Any): string => config.job.trim();

export default definePlugin({
  id: 'push',
  name: 'Push check',
  what: 'Jobs that have to call in on time',
  about: 'Gives a job its own address, and raises an alert when the job fails or does not call in on time.',
  group: 'Metrics',
  icon: 'clock',
  provides: { check },
  connect: {
    via: 'none',
    fields: {
      job: { type: 'text', label: 'Job', example: 'Photo import' },
      every: {
        type: 'choice',
        label: 'Calls every',
        choices: intervals,
        default: '1d',
        what: 'An alert follows when a tenth of this time passes without a call, at most an hour',
      },
    },
    guide: {
      get: 'Set up job',
      steps: [
        'Enter the name of the job and how often it runs, and connect',
        'Copy the *Address for calls* that is shown after that',
        'Let the job open this address at the end, for example with *curl*',
      ],
      access: 'Nothing',
      commands: [
        {
          label: 'After a job',
          text: 'job && curl -fsS -m 10 --retry 3 "ADDRESS"',
          what: 'Calls in when the job works',
        },
        { label: 'Always', text: 'job; curl -fsS -m 10 --retry 3 "ADDRESS/$?"', what: 'Also tells when the job fails' },
      ],
      docs: 'https://github.com/SilkePilon/labstead/tree/main/plugins/push#readme',
    },
    test: async (lab) => {
      if (!nameOf(lab)) throw new HostError('input', 'The job needs a name');
      return { name: nameOf(lab) };
    },
  },
  collect: {
    job: {
      every: '30s',
      run: async (lab) => {
        const job = await readJob(lab);
        const state = stateOf(job, lengthOf(lab.config.every), Date.now());
        return {
          check: {
            id: lab.connection.id,
            name: nameOf(lab),
            type: 'other',
            createdAt: job.created,
            ...state,
          },
        };
      },
    },
  },
  actions: {
    pause: {
      on: 'check',
      when: { state: ['running', 'starting', 'down'] },
      run: async (lab) => {
        await saveJob(lab, { ...(await readJob(lab)), paused: true, since: Date.now() });
        lab.refresh('job');
      },
    },
    resume: {
      on: 'check',
      when: { state: ['stopped'] },
      run: async (lab) => {
        const now = Date.now();
        const { created } = await readJob(lab);
        await saveJob(lab, { created, since: now, last: now });
        lab.refresh('job');
      },
    },
  },
  receiver: {
    what: 'Gets the calls of a job',
    handle: async (lab, { method, path, query, text }) => {
      if (!['GET', 'POST', 'HEAD'].includes(method)) return { status: 405 };
      const call = readCall(path, query, text);
      if (!call) return { status: 404, text: 'Use the address itself, or /start, /fail or an exit code after it' };
      await saveJob(lab, applyCall(await readJob(lab), call, Date.now()));
      lab.refresh('job');
      return { json: { ok: true } };
    },
  },
});
