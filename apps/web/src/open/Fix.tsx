import type { Issue, UpdateStep } from '@labstead/protocol';
import { useRef, useState } from 'react';
import { Decide, Progress } from '../assistant/Cards';
import { Button } from '../components/arc/button/button';
import { Area } from '../dither/charts';
import { DAY, HOUR, useFormat, useMinute } from '../format';
import { fileDiff } from '../lib/diff';
import { safeLink } from '../lib/safe-link';
import { useAction, useWork } from '../live/action';
import { run } from '../live/call';
import { useIssues, useItem, useItems, useList, useMay, useSettings } from '../live/hooks';
import { type AnyItem, actionsFor, can, kindOf } from '../live/kinds';
import { useSeries } from '../live/series';
import { closeView, pushView, type View } from '../state/ui';
import { Act } from '../ui/act';
import { Files } from '../ui/code';
import { Flow, type FlowStep } from '../ui/flow';
import { Icon, type IconName, isIcon } from '../ui/icon';
import { Step } from '../ui/step';
import { type Incident, type Repair, useIncident } from '../widgets/git/repair';
import { iconOf, titleOf } from '../widgets/git/use-changes';
import { AiTag } from '../widgets/made/face';
import { IssueMark } from './issue';
import { Axis, valueAt } from './period';
import { Frame } from './Sheet';
import './git.css';

const MOST_EVENTS = 5;
const AROUND = 3;
const MARK_LEFT = 0.72;

const rolled: FlowStep = { name: 'Rolled out', doing: 'Rolling out…', icon: 'sync' };
const running: FlowStep = { name: 'Running', doing: 'Starting…', icon: 'play' };
const first: Record<'pull' | 'undo', FlowStep> = {
  pull: { name: 'Merged', doing: 'Merging…', icon: 'merge' },
  undo: { name: 'Changed', doing: 'Changing files…', icon: 'undo' },
};
const stageOf = (text: string | undefined) =>
  /^(start|verif|check)/i.test(text ?? '') ? 2 : /^(sync|download|roll|install)/i.test(text ?? '') ? 1 : 0;

function startOf(repair: Repair): { label: string; start: () => Promise<unknown>; kind: 'pull' | 'undo' } | undefined {
  if (repair.type === 'pull')
    return {
      label: 'Merge fix',
      kind: 'pull',
      start: () => run('apps.merge', { id: repair.app, change: repair.pending.id }),
    };
  if (repair.type === 'update')
    return {
      label: `Roll back to ${repair.to}`,
      kind: 'undo',
      start: () => run('updates.undo', { id: repair.id }),
    };
  if (repair.type === 'undo')
    return {
      label: repair.to ? `Roll back to ${repair.to}` : 'Roll back the change',
      kind: 'undo',
      start: () => run('apps.undo', { id: repair.app, change: repair.id }),
    };
  return undefined;
}

function Foot({ issue, incident, over }: { issue: Issue; incident: Incident; over: boolean }) {
  const { repair } = incident;
  const begin = repair && startOf(repair);
  const kept = useRef(begin?.kind ?? 'undo');
  if (begin) kept.current = begin.kind;
  const work = useWork(`fix ${issue.id}`, () => begin!.start());
  const rolling = useList('waiting').find(({ target, state }) => state === 'rollingBack' && target.id === issue.on);
  const begun = useRef(false);
  const busy = work.phase === 'asking' || work.phase === 'busy' || Boolean(rolling);
  if (busy || work.phase === 'done') begun.current = true;
  if (begun.current && work.phase === 'failed') begun.current = false;
  if (over || begun.current) {
    const steps = [first[kept.current], rolled, running];
    const step = rolling?.steps.find(({ state }) => state === 'busy');
    const at = over
      ? steps.length
      : step
        ? step.id === 'write'
          ? 0
          : step.id === 'sync' || step.id === 'install'
            ? 1
            : 2
        : busy
          ? stageOf(work.text)
          : 2;
    return over && !begun.current ? (
      <>
        <span className="grow" />
        <Button onClick={closeView}>Done</Button>
      </>
    ) : (
      <Flow steps={steps} at={at}>
        {over && <Button onClick={closeView}>Done</Button>}
      </Flow>
    );
  }
  if (repair?.type === 'task')
    return repair.task.state === 'approval' ? <Decide task={repair.task} /> : <Progress task={repair.task} />;
  if (repair?.type === 'action') return <Direct issue={issue} fix={repair.fix} />;
  if (!begin) return <Investigate issue={issue} incident={incident} />;
  const pull = repair?.type === 'pull' ? repair.pending.pull : undefined;
  const link = safeLink(pull?.link);
  const checks =
    pull?.blocked ??
    (pull?.checks === 'passed'
      ? 'All checks passed'
      : pull?.checks === 'failed'
        ? 'Checks failed'
        : pull?.checks === 'running'
          ? 'Checks are running'
          : undefined);
  return (
    <>
      <Button disabled={Boolean(pull?.blocked) || pull?.checks === 'running'} onClick={work.run}>
        {work.phase === 'failed' ? 'Retry' : begin.label}
      </Button>
      {link && (
        <Button variant="ghost" onClick={() => window.open(link, '_blank', 'noopener')}>
          Open {pull?.name ?? 'pull request'}
        </Button>
      )}
      <span className="grow" />
      <span className={work.phase === 'failed' ? 'bad' : 'quiet'} role={work.phase === 'failed' ? 'alert' : undefined}>
        {work.phase === 'failed' ? work.fault : work.phase === 'approval' ? 'Pending approval' : checks}
      </span>
    </>
  );
}
function Direct({ issue, fix }: { issue: Issue; fix: NonNullable<Issue['fix']> }) {
  const on = issue.kind && issue.on ? { kind: issue.kind, id: issue.on } : undefined;
  const { item } = useItem(issue.kind ?? '', issue.on);
  const offer = item && actionsFor(item as AnyItem).find((action) => action.id === fix.action);
  const work = useAction(fix.action, on, fix.input);
  const busy = work.phase === 'asking' || work.phase === 'busy';
  const [sure, setSure] = useState(false);
  const asks = Boolean(offer?.confirm || offer?.strong);
  return (
    <>
      <Button
        disabled={busy}
        onClick={() => {
          if (asks && !sure) return setSure(true);
          setSure(false);
          work.run();
        }}
      >
        {busy ? (offer?.busy ?? 'Starting…') : sure ? 'Confirm' : work.phase === 'failed' ? 'Retry' : fix.label}
      </Button>
      <span className="grow" />
      <span className={work.phase === 'failed' ? 'bad' : 'quiet'}>
        {work.phase === 'failed' ? work.fault : busy ? work.text : ''}
      </span>
    </>
  );
}
function Investigate({ issue, incident }: { issue: Issue; incident: Incident }) {
  const ai = useSettings().assistant.on;
  const may = useMay('alerts');
  if (incident.investigating) return <span className="quiet">Looking for the cause…</span>;
  return (
    <>
      <span className="grow" />
      {ai && may && !incident.byAssistant && (
        <Act
          id={`look ${issue.id}`}
          label="Find the cause with AI"
          done="Started"
          start={() => run('assistant.look', { issue: issue.id })}
        />
      )}
    </>
  );
}

function useMetric(issue: Issue) {
  const check = useItems('check').items.find(({ app }) => app && app === (issue.app ?? issue.on));
  const item = useItem(issue.kind ?? '', issue.on).item as AnyItem | undefined;
  if (check && check.responseTime !== undefined && (issue.kind === 'app' || issue.app))
    return { kind: 'check', id: check.id, field: 'responseTime', item: check as unknown as AnyItem };
  const fields = Object.entries(kindOf(issue.kind ?? '')?.fields ?? {}).filter(
    ([name, info]) => info.history && !info.counter && typeof item?.[name] === 'number',
  );
  const named = fields.find(([name]) => issue.rule.toLowerCase().includes(name.toLowerCase())) ?? fields[0];
  return item && named ? { kind: item.kind, id: item.id, field: named[0], item } : undefined;
}
function Figure({ issue, at, flag }: { issue: Issue; at?: number; flag: string }) {
  const format = useFormat();
  const metric = useMetric(issue);
  const { values, from, to } = useSeries(metric?.kind ?? '', metric?.id, metric?.field ?? '', 'day');
  const [hover, setHover] = useState<number | null>(null);
  if (!metric) return null;
  const info = kindOf(metric.kind)?.fields[metric.field];
  const now = metric.item[metric.field] as number | undefined;
  const away = metric.item.state === 'down';
  const shown = hover === null ? (away ? null : (now ?? null)) : valueAt(values, hover);
  const [value, unit] = format.field(shown, info, metric.field);
  const mark = at !== undefined && at > from && at < to ? (at - from) / (to - from) : undefined;
  const label = info?.label ?? metric.field.replace(/([A-Z])/g, ' $1').toLowerCase();
  return (
    <>
      <div className="figure">
        <p className="big tab">
          {value}
          <small>{unit}</small>
        </p>
        <p className="figure-line">
          {hover === null
            ? label.replace(/^./, (letter) => letter.toUpperCase())
            : format.at(from + hover * (to - from), DAY)}
        </p>
      </div>
      <div className="marked">
        <Area values={values} hover={hover} onHover={setHover} mark={mark} className="chart short" />
        {mark !== undefined && (
          <span
            className="flag"
            style={
              mark > MARK_LEFT
                ? { left: 'auto', right: `calc(${(1 - mark) * 100}% + 10px)` }
                : { left: `calc(${mark * 100}% + 10px)` }
            }
          >
            {flag}
          </span>
        )}
      </div>
      <Axis period="day" from={from} to={to} />
    </>
  );
}

const eventIcons: Record<string, IconName> = {
  restart: 'restart',
  crash: 'crash',
  outage: 'alert',
  start: 'play',
  stop: 'stop',
  reboot: 'reboot',
  maintenance: 'settings',
  other: 'history',
};
const reached = ({ state, at }: UpdateStep) => state === 'done' && at !== undefined;
function useStory(issue: Issue, { cause, app, update }: Incident, ended: number | null) {
  const events = useItems('event').items;
  const found = useItem('app', app).item;
  const sync = useItem('gitops', found?.gitops).item;
  const steps = (update?.steps ?? []).filter(reached);
  const from = (cause?.at ?? issue.since) - HOUR / 2;
  const rows: { at: number; icon: IconName; text: string }[] = [
    ...(update?.startedAt
      ? [{ at: update.startedAt, icon: 'update' as const, text: `Update to ${update.to} started` }]
      : []),
    ...steps.map(({ at, icon, name }) => ({ at: at!, icon: isIcon(icon) ? icon : ('check' as const), text: name })),
    ...(cause && !steps.length
      ? [{ at: cause.at, icon: iconOf(cause), text: `${titleOf(cause, found)} installed` }]
      : []),
    ...(cause && !steps.length && sync?.syncedAt && sync.syncedAt > cause.at && sync.syncedAt < issue.since
      ? [{ at: sync.syncedAt, icon: 'sync' as const, text: 'Synced with git' }]
      : []),
    ...events
      .filter((event) => event.at >= from && (event.app === app || (event.machine && event.machine === issue.on)))
      .sort((a, b) => a.at - b.at)
      .slice(0, MOST_EVENTS)
      .map((event) => ({
        at: event.at,
        icon: eventIcons[event.type] ?? 'history',
        text: event.reason ? `${event.name}: ${event.reason}` : event.name,
      })),
    { at: issue.since, icon: 'alert', text: issue.title },
    ...(ended ? [{ at: ended, icon: 'check' as const, text: 'Resolved' }] : []),
  ];
  return rows.sort((a, b) => a.at - b.at);
}

export default function Fix({ id }: View) {
  const all = useList('issues');
  const opening = [useIssues().state, useItems('change').state].includes('loading');
  const last = useRef<Issue | undefined>(undefined);
  const open = all.find((issue) => issue.id === id);
  if (open) last.current = open;
  const shown = last.current;
  const gone = useRef<number | null>(null);
  if (!open && shown && gone.current === null) gone.current = Date.now();
  if (open) gone.current = null;
  if (!shown)
    return (
      <Frame loading={opening} lead={<Icon name="alert" size={18} />} title="Issue">
        <p className="none">{opening ? 'Loading…' : 'This issue is resolved'}</p>
      </Frame>
    );
  return <Shown issue={shown} ended={open ? open.ended : gone.current} loading={opening} />;
}
function Shown({ issue, ended, loading }: { issue: Issue; ended: number | null; loading: boolean }) {
  const format = useFormat();
  useMinute();
  const ai = useSettings().assistant.on;
  const incident = useIncident(issue);
  const kept = useRef(incident);
  if (!ended && (incident.repair || !kept.current.repair)) kept.current = incident;
  const { cause, files, text, app, byAssistant, repair, update } = kept.current;
  const to = update?.to ?? cause?.after;
  const found = useItem('app', app).item;
  const parts = useItems('part').items;
  const mayLogs = useMay('logs');
  const logs =
    mayLogs && found && (can(found, 'logs') || parts.some((part) => part.app === found.id && can(part, 'logs')));
  const story = useStory(issue, kept.current, ended);
  const over = ended !== null;
  const running = over && found?.state === 'running';
  const pull = repair?.type === 'pull' ? repair.pending.pull : undefined;
  const skips = repair && 'skips' in repair ? repair.skips : undefined;
  const back = repair && 'to' in repair ? repair.to : undefined;
  const what = back
    ? `Rolls back to ${back}${skips ? ` and skips version ${skips}` : ''}`
    : repair?.type === 'undo'
      ? 'Undoes the last change of this app'
      : undefined;
  const hadFoot = useRef(false);
  const may = useMay('alerts');
  const { investigating, byAssistant: looked } = kept.current;
  if (over || repair || investigating || (ai && may && !looked)) hadFoot.current = true;
  return (
    <Frame
      loading={loading}
      lead={<IssueMark issue={issue} size={42} />}
      title={running ? `${found.name} is running` : issue.title}
      note={
        over
          ? `Resolved after ${format.lasted(ended - issue.since)}`
          : `Since ${format.since(issue.since)}, ${format.lasted(Date.now() - issue.since)}`
      }
      actions={
        found &&
        logs && (
          <Button size="sm" variant="secondary" onClick={() => pushView({ name: 'app', id: found.id, tab: 'logs' })}>
            <Icon name="terminal" /> Logs
          </Button>
        )
      }
      foot={hadFoot.current ? <Foot issue={issue} incident={kept.current} over={over} /> : undefined}
    >
      <Figure
        issue={issue}
        at={update?.startedAt ?? update?.steps.find(reached)?.at ?? cause?.at ?? issue.since}
        flag={to ? `Update to ${to}` : cause ? 'Change' : 'Start'}
      />
      <div className="split">
        <section>
          <h3 className="sub">Timeline</h3>
          <ol className="story">
            {story.map(({ at, icon, text: line }) => (
              <li key={`${at} ${line}`}>
                <Icon name={icon} size={16} />
                <span>{line}</span>
                <time className="tab">{format.since(at)}</time>
              </li>
            ))}
          </ol>
          {text && (
            <p className="prose">
              {byAssistant && ai && <AiTag size={20} />} {text}
            </p>
          )}
        </section>
        <section>
          <h3 className="sub">
            Fix{' '}
            {pull && (
              <span>
                {pull.name === 'merge request' ? 'Merge' : 'Pull'} request {pull.id.replace(/^.*#/, '')}
              </span>
            )}
          </h3>
          {files.length > 0 ? (
            <Files
              files={files.map((file) => fileDiff(file))}
              full={files.map((file) => fileDiff(file, AROUND))}
              open
            />
          ) : (
            cause?.after &&
            back && (
              <p className="fix-step">
                <Icon name="undo" size={17} /> <Step from={cause.after} to={back} />
              </p>
            )
          )}
          {(!repair || what) && <p className="prose">{repair ? what : 'No known fix'}</p>}
        </section>
      </div>
    </Frame>
  );
}
