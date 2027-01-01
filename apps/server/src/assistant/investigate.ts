import type { Issue, Report, Task } from '@labstead/protocol';
import type { Core, Who } from '../core.ts';
import { messageOf, Problem } from '../problem.ts';
import { answer, explain, type Tools } from './loop.ts';
import type { Models } from './models.ts';
import { reportPrompt, stamped } from './prompt.ts';
import type { Reports } from './reports.ts';
import { Run } from './run.ts';
import { createSight } from './tools/sight.ts';
import { clip, fence, oneLine, redact } from './tools/text.ts';
import type { Hand } from './tools/types.ts';

const PER_DAY = 5;
const DAY = 86_400_000;
const PATIENCE = 90_000;
const STEPS = 20;
const leadOf = (text: string) => {
  const [first = ''] = text.split(/\n\s*\n/);
  return oneLine(first, 90).replace(/\.$/, '');
};

export const createDetective = (core: Core, { reports, ...tools }: Tools & { reports: Reports }) => {
  const { models, usage } = tools;
  const log = core.log('assistant');
  const waiting = new Map<string, NodeJS.Timeout>();
  let running: { stop: AbortController; id: string } | null = null;
  const queue: { issue: Issue; report: Report }[] = [];

  const work = async ({ issue, report }: { issue: Issue; report: Report }) => {
    const stop = new AbortController();
    running = { stop, id: report.id };
    const me = core.access.system('tasks');
    const who: Who = { me, site: '' };
    const run = new Run(report.id, { talk: report.id, title: report.title, time: report.time });
    let brain: Awaited<ReturnType<Models['pick']>> | undefined;
    try {
      brain = await models.pick();
      usage.check(brain);
      const hand: Hand = {
        core,
        who,
        acts: { me: core.access.system('site'), site: '' },
        sight: createSight(core, me),
        signal: stop.signal,
        from: 'report',
        asked: '',
        widgets: [],
        foreign: true,
        show: (part) => run.show(part),
      };
      const settings = core.settings.get();
      const facts = [
        `Title: ${oneLine(issue.title, 200)}`,
        issue.why && `Detail: ${oneLine(redact(issue.why), 300)}`,
        issue.kind && issue.on && `Item: ${issue.kind} ${issue.on}`,
        issue.app && `App: ${issue.app}`,
        `Started: ${stamped('', settings, issue.since).trim()}`,
      ].filter(Boolean);
      const result = await answer({
        core,
        ...tools,
        brain,
        hand,
        instructions: reportPrompt(hand),
        messages: [
          { role: 'user', content: stamped(`Find the cause of this issue.\n${fence(facts.join('\n'))}`, settings) },
        ],
        talk: 'report',
        sink: run,
        steps: STEPS,
        effort: 'medium',
      });
      usage.add(brain, { input: 0, cached: 0, written: 0, output: 0 }, 1);
      const approval = run.parts.find((part) => part.type === 'approval');
      const open = approval?.type === 'approval' ? core.tasks.get(approval.task) : undefined;
      reports.save(report.id, {
        title: leadOf(result.text),
        text: clip(result.text, 4000),
        parts: run.parts.filter((part) => part.type !== 'text'),
        state: open?.state === 'approval' ? 'approval' : 'done',
        ...(approval?.type === 'approval' ? { task: approval.task } : {}),
      });
    } catch (error) {
      log.warn('An investigation failed', { issue: issue.id, error: messageOf(error) });
      const why = stop.signal.aborted
        ? 'Stopped before the cause was found.'
        : brain
          ? explain(error, brain)
          : error instanceof Problem
            ? error.message
            : 'The assistant was not available.';
      reports.save(report.id, { text: why, state: 'failed', parts: run.parts.filter((part) => part.type !== 'text') });
    } finally {
      running = null;
      next();
    }
  };
  const next = () => {
    if (running) return;
    const one = queue.shift();
    if (one) void work(one);
  };
  const begin = (issue: Issue) => {
    const report = reports.make(issue);
    queue.push({ issue, report });
    next();
    return report;
  };
  const wanted = () => {
    const { assistant } = core.settings.get();
    return assistant.on && assistant.investigate;
  };

  return {
    look(id: string, who: Who): Report {
      const issue = createSight(core, who.me)
        .issues()
        .find((one) => one.id === id);
      if (!issue) throw new Problem(404, 'issue', 'This issue is not open anymore');
      const known = reports.known(issue, Date.now() - DAY);
      if (known && known.state !== 'failed') return known;
      if (reports.today(Date.now()) >= PER_DAY * 2) throw new Problem(429, 'pace', 'Too many investigations today');
      return begin(issue);
    },
    opened(issue: Issue, patience = PATIENCE) {
      if (!wanted() || issue.tone !== 'bad' || issue.muted || waiting.has(issue.id)) return;
      if (reports.known(issue, Date.now() - DAY)) return;
      const timer = setTimeout(() => {
        waiting.delete(issue.id);
        const now = core.alerts.open().find((one) => one.id === issue.id);
        if (!now || now.ended || now.muted || !wanted()) return;
        if (reports.known(now, Date.now() - DAY)) return;
        if (reports.today(Date.now()) >= PER_DAY) return log.info('No more investigations today', { limit: PER_DAY });
        begin(now);
      }, patience);
      timer.unref();
      waiting.set(issue.id, timer);
    },
    decided(task: Task) {
      const report = reports.byTask(task.id);
      if (!report || task.state === 'approval' || task.state === 'busy' || task.state === 'waiting') return;
      reports.save(report.id, { state: task.state === 'failed' ? 'failed' : 'done' });
    },
    wake() {
      for (const report of reports.open()) {
        const task = report.task ? core.tasks.get(report.task) : undefined;
        if (report.state === 'busy')
          reports.save(report.id, { state: 'failed', text: 'The site was restarted during this investigation.' });
        else if (!task) reports.save(report.id, { state: 'done' });
        else this.decided(task);
      }
    },
    close() {
      for (const timer of waiting.values()) clearTimeout(timer);
      waiting.clear();
      for (const { report } of queue.splice(0))
        reports.save(report.id, { state: 'failed', text: 'The assistant was turned off.' });
      running?.stop.abort(new Error('Stopped'));
    },
  };
};
