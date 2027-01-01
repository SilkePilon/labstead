import type { Waiting } from '@labstead/protocol';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Bars } from '../dither/charts';
import { still } from '../dither/engine';
import { useFormat, useMinute } from '../format';
import { diffLines, fileDiff } from '../lib/diff';
import { useItems, useSettings } from '../live/hooks';
import { serverNow } from '../live/time';
import { Files } from '../ui/code';
import { Icon, isIcon } from '../ui/icon';
import { AppMark } from '../ui/logo';
import { Step } from '../ui/step';
import { AiTag } from '../widgets/made/face';
import { Fleet } from './Fleet';
import { Foot } from './Foot';
import { Head } from './Head';
import { slide } from './List';
import { Log } from './Log';
import { Path, Sign } from './Marks';
import { Notes } from './Notes';
import { groupOf, nightOf, type Plan } from './plan';
import { Quiet } from './Quiet';
import { Result } from './Result';
import { useTypical } from './requests';
import { isQueued, stageOf } from './stage';
import { useStops } from './stops';
import { Verdict } from './Verdict';
import { downText, lastText, nextAt, typeText, whenText } from './words';

const CHEER = 2600;
const MOST_LINES = 3;
const MOST_APPS = 5;
const AROUND = 3;
const plain = new Set(['download', 'package']);

export const useDiffs = (files: readonly { path: string; before: string; after: string }[]) =>
  useMemo(
    () => ({
      few: files.map((file) => fileDiff(file)),
      full: files.map((file) => fileDiff(file, AROUND)),
      lines: files.reduce((sum, file) => sum + diffLines(file.before, file.after).length, 0),
    }),
    [files],
  );

function useCheer({ state }: Waiting) {
  const before = useRef(state);
  const [cheer, setCheer] = useState(false);
  const done = state === 'installed' || state === 'rolledBack';
  const fresh = done && (before.current === 'installing' || before.current === 'rollingBack');
  useEffect(() => {
    before.current = state;
    if (!fresh || still()) return;
    setCheer(true);
    const timer = setTimeout(() => setCheer(false), CHEER);
    return () => clearTimeout(timer);
  }, [state]);
  return done && cheer;
}

function verdictOf(one: Waiting, when: string | undefined) {
  if (one.fix?.state === 'busy') return 'Preparing the fix…';
  switch (one.state) {
    case 'installing':
      return isQueued(one.steps) ? 'Waiting…' : 'Installing…';
    case 'rollingBack':
      return 'Rolling back…';
    case 'installed':
      return 'Installed';
    case 'rolledBack':
      return 'Rolled back';
    case 'failed':
      return 'Failed';
    case 'skipped':
      return 'Version skipped';
    case 'scheduled':
      if (one.planned === 'idle') return 'Scheduled on idle';
      if (one.planned === 'time')
        return when === 'Now'
          ? 'Starts now'
          : `Scheduled ${/^\d/.test(when ?? '') ? `for ${when}` : (when ?? '').toLowerCase()}`;
      return one.verdict;
    default:
      return one.verdict;
  }
}

export function Pane({ one, plan, onPick }: { one: Waiting; plan: Plan; onPick: (id: string) => void }) {
  const format = useFormat();
  useMinute();
  const group = groupOf(one);
  const running = group === 'running' || group === 'undo';
  const done = group === 'done';
  const failed = group === 'failed';
  const over = done || failed || group === 'back';
  const mending = one.fix?.state === 'busy';
  const fixed = one.fix?.state === 'ready';
  const cheer = useCheer(one);
  const when = whenText(one, serverNow(), format);
  const byHand = group === 'self' && one.planned !== 'rule';
  const grade = failed ? 'stop' : running || over || mending || group === 'skipped' || byHand ? 'ok' : one.grade;
  const stops = useStops(one.steps, one.target, done && one.downtime.measured ? one.downtime.expected : undefined);
  const { few, full, lines } = useDiffs(one.files);
  const [opened, setOpened] = useState(false);
  const typical = useTypical(one);
  const { units, assistant } = useSettings();
  const { timeZone } = units;
  const ai = assistant.on;
  const apps = useItems('app').items;
  const affected = one.affects.flatMap((id) => apps.find((app) => app.id === id) ?? []);
  const reason = failed || group === 'back' ? one.problem : one.fix?.state === 'failed' ? one.fix.step : undefined;
  const at = one.steps.find(({ id }) => id === 'start')?.at ?? one.installedAt ?? one.steps.find((step) => step.at)?.at;
  const { last } = one.downtime;
  const log = (
    <Log
      log={one.log}
      task={one.task}
      busy={running}
      why={failed || group === 'back' ? (one.problem ?? true) : undefined}
    />
  );
  const what =
    one.target.kind !== 'app' && one.machines.length > 0 ? (
      <Fleet machines={one.machines} task={one.task} state={running ? 'going' : done ? 'done' : 'before'} />
    ) : (
      few.length > 0 && <Files files={few} full={full} onOpen={(count) => setOpened(count > 0)} />
    );
  const plannedAt =
    group === 'self' && one.plannedAt !== null
      ? one.plannedAt
      : one.grade !== 'stop' && !one.needs.includes('sessions') && (group === 'look' || group === 'ok')
        ? nextAt(nightOf(plan), serverNow(), timeZone)
        : undefined;
  return (
    <article className="up-pane">
      <div className="up-scroll">
        <Head
          target={one.target}
          grade={grade}
          done={done}
          under={<Step from={one.installed} to={one.available} />}
          side={typeText(one, format)}
          note={
            one.releasedAt ? (format.daysFrom(one.releasedAt) === 0 ? 'Today' : format.ago(one.releasedAt)) : undefined
          }
        />
        <p role="status" className={`up-verdict ${done ? 'done' : grade}`}>
          {(done || group === 'back') && <Icon name="check" size={21} weight={2.4} />}
          <Verdict text={verdictOf(one, when)} />
        </p>
        {reason && <p className="up-why">{reason}</p>}
        <AnimatePresence initial={false}>
          {(running || over) && stops.length > 0 && (
            <motion.div
              className="up-way"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={slide}
            >
              <Path
                stops={stops}
                at={done ? stops.length : stageOf(one.steps)}
                done={done || group === 'back'}
                cheer={cheer}
              />
            </motion.div>
          )}
        </AnimatePresence>
        <Notes notes={one.notes} packages={one.packages} />
        <AnimatePresence initial={false}>
          {fixed && !running && !done && (
            <motion.div
              className="up-way"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={slide}
            >
              <section className="up-mend">
                <h4>
                  {ai && <AiTag size={22} />} Fix
                  <span className="tab">Not installed yet</span>
                </h4>
                <Files files={few} full={full} open />
                <div className="up-note">
                  {one.fix?.note?.split(/\n+/).map((line) => (
                    <p key={line}>{line.replace(/^[-*]\s*/, '')}</p>
                  ))}
                  <p className="up-safe">
                    <Icon name="eye" size={15} /> Nothing is installed before this is confirmed
                  </p>
                </div>
              </section>
            </motion.div>
          )}
        </AnimatePresence>
        {(over ? !fixed : running) && what}
        {(over || running) && log}
        {over ? (
          at !== undefined && (
            <Result target={one.target} machines={one.machines} at={at} effect={one.effect} broke={failed} />
          )
        ) : (
          <>
            {one.checks.length > 0 && (
              <ul className="up-facts">
                {one.checks.map(({ id, icon, name, value, note, result }) => (
                  <li key={id} className={`up-fact ${result}`}>
                    <div>
                      <span className="up-fact-name">
                        <Icon name={isIcon(icon) ? icon : 'check'} size={15} />
                        <span className="cut">{name}</span>
                        {!(result === 'ok' && plain.has(icon)) && <Sign grade={result} />}
                      </span>
                      <b className="cut" title={value}>
                        {value}
                      </b>
                      {note && (
                        <span className="cut" title={note}>
                          {note}
                        </span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <section className="up-stops">
              {affected.length > 0 && (
                <span className="up-who">
                  {affected.slice(0, MOST_APPS).map(({ id, name, logo }) => (
                    <AppMark key={id} name={logo} label={name} size={32} />
                  ))}
                  {affected.length > MOST_APPS && (
                    <span className="up-more-marks tab">+{affected.length - MOST_APPS}</span>
                  )}
                </span>
              )}
              <p>
                <b>{downText(one.downtime, format)}</b>
                <span>{lastText(one.downtime, format)}</span>
              </p>
              {last.filter((down) => down > 0).length > 2 && (
                <Bars
                  className="up-last"
                  top={Math.max(...last) * 1.15}
                  stacks={last
                    .toReversed()
                    .map((down, i) => ({ key: String(i), parts: [{ value: down, tone: 'tint' }] }))}
                />
              )}
            </section>
            {!running && !mending && !fixed && what}
          </>
        )}
        <AnimatePresence initial={false} mode="popLayout">
          {typical && !running && !over && !fixed && !(opened && lines > MOST_LINES) && (
            <Quiet key="usage" typical={typical} plan={plannedAt} sure={group === 'self'} />
          )}
        </AnimatePresence>
      </div>
      <Foot one={one} plan={plan} quiet={typical?.quiet} cheer={cheer} onPick={onPick} />
    </article>
  );
}
