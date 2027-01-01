import type { Past } from '@labstead/protocol';
import { useMemo, useState } from 'react';
import { Tooltip } from '../components/arc/tooltip/tooltip';
import { Bars } from '../dither/charts';
import { useFormat } from '../format';
import { run } from '../live/call';
import { useIssues, useList, useMay } from '../live/hooks';
import { pushView } from '../state/ui';
import { Files } from '../ui/code';
import { Tide } from '../ui/flow';
import { Icon } from '../ui/icon';
import { Step } from '../ui/step';
import { useAsk } from './ask';
import { Fleet } from './Fleet';
import { Head } from './Head';
import { useInView } from './List';
import { Log } from './Log';
import { Mark, Path, RED } from './Marks';
import { useDiffs } from './Pane';
import { DAYS, daysOf } from './past-days';
import { Result } from './Result';
import { stageOf } from './stage';
import { useStops } from './stops';
import type { useAllPast } from './use-past';
import { pastWord, roughly } from './words';

type Pasts = ReturnType<typeof useAllPast>;
export function HistoryList({
  past: { list, more, busy },
  pick,
  onPick,
}: {
  past: Pasts;
  pick: string | null;
  onPick: (id: string) => void;
}) {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const box = useInView(pick);
  const days = useMemo(() => daysOf(list, format), [list, format]);
  const sum = (key: 'good' | 'bad') => days.reduce((all, day) => all + day[key], 0);
  const shown = hover === null ? { good: sum('good'), bad: sum('bad') } : days[hover]!;
  const groups = Map.groupBy(list, ({ endedAt }) => format.dayKey(endedAt));
  const nameOf = (time: number) => {
    const away = format.daysFrom(time);
    return away === 0 ? 'Today' : away === -1 ? 'Yesterday' : format.longDate(time);
  };
  const hovered = hover === null ? 0 : Date.now() - (DAYS - 1 - hover) * 86_400_000;
  return (
    <div ref={box} className="up-list">
      <div className="up-month">
        <p className="tab">
          <b>{shown.good + shown.bad}</b>
          {hover === null ? ` in ${DAYS} days` : ` on ${nameOf(hovered)}`}
          <span className={shown.bad ? 'stop' : ''}>{shown.bad ? `${shown.bad} failed` : 'None failed'}</span>
        </p>
        <Bars
          className="up-bars"
          top={Math.max(5, ...days.map(({ good, bad }) => good + bad)) + 1}
          hover={hover}
          onHover={setHover}
          stacks={days.map(({ good, bad }, i) => ({
            key: String(i),
            parts: [
              { value: bad, tone: RED },
              { value: good, tone: 'tint' },
            ],
          }))}
        />
      </div>
      {[...groups].map(([day, own]) => (
        <section key={day}>
          <h3 className="sub">{nameOf(own[0]!.endedAt)}</h3>
          {own.map((one) => (
            <Line key={one.id} one={one} on={one.id === pick} onPick={() => onPick(one.id)} />
          ))}
        </section>
      ))}
      {more && (
        <button type="button" className="up-older" disabled={busy} onClick={more}>
          {busy ? 'Loading…' : 'Show older updates'}
        </button>
      )}
    </div>
  );
}
function useUndoing({ target, available }: Past) {
  return useList('waiting').find(
    (one) => one.state === 'rollingBack' && one.target.id === target.id && one.available === available,
  );
}
function Line({ one, on, onPick }: { one: Past; on: boolean; onPick: () => void }) {
  const format = useFormat();
  const undoing = useUndoing(one);
  const gone = one.state === 'rolledBack';
  const bad = one.state === 'failed';
  return (
    <button type="button" className="up-line" aria-current={on} onClick={onPick}>
      <Mark target={one.target} size={38} grade={bad ? 'stop' : 'ok'} busy={Boolean(undoing)} />
      <span className="text">
        <b className="cut">{one.target.name}</b>
        <Step from={gone ? one.available : one.installed} to={gone ? one.installed : one.available} />
      </span>
      {(bad || gone) && (
        <Tooltip content={pastWord[one.state]}>
          <span role="img" aria-label={pastWord[one.state]} className={`need ${bad ? 'stop' : 'ok'}`}>
            <Icon name={bad ? 'failed' : 'undo'} size={16} />
          </span>
        </Tooltip>
      )}
      <span className="up-when tab">{format.clock(one.endedAt)}</span>
    </button>
  );
}

const SURE = 'undo';
export function HistoryPane({ one }: { one: Past }) {
  const format = useFormat();
  const may = useMay('updates');
  const undoing = useUndoing(one);
  const { issues } = useIssues();
  const [sure, setSure] = useState(false);
  const { ask, busy, fault } = useAsk();
  const { few, full } = useDiffs(one.files);
  const steps = undoing?.steps ?? one.steps;
  const stops = useStops(steps, one.target, undoing ? undefined : one.downtime);
  const bad = one.state === 'failed' && !undoing;
  const back = one.state === 'rolledBack';
  const at = one.steps.find(({ id }) => id === 'start')?.at ?? one.startedAt;
  const issue = bad ? issues.find((open) => open.rule === 'updates.failed' && open.on === one.target.id) : undefined;
  const again = async () => {
    if (!sure) return setSure(true);
    setSure(false);
    await ask(SURE, () => run('updates.undo', { id: one.id }));
  };
  return (
    <article className="up-pane">
      <div className="up-scroll">
        <Head
          target={one.target}
          grade={bad ? 'stop' : 'ok'}
          under={<Step from={one.installed} to={one.available} />}
          side={one.automatic ? 'Automatic' : 'Manual'}
          note={`${format.day(one.endedAt)}, ${format.clock(one.endedAt)}`}
        />
        <p className={`up-verdict ${bad ? 'stop' : 'ok'}`}>{undoing ? 'Rolling back…' : pastWord[one.state]}</p>
        {one.problem && !undoing && <p className="up-why">{one.problem}</p>}
        {stops.length > 0 && <Path stops={stops} at={stageOf(steps)} />}
        {one.target.kind !== 'app' && one.target.kind !== 'site' && !few.length ? (
          one.target.kind === 'machine' && <Fleet machines={[one.target.id]} state="done" />
        ) : (
          <Files files={few} full={full} />
        )}
        <Log
          key={`${one.id} log`}
          log={one.log}
          task={undoing?.task}
          busy={Boolean(undoing)}
          why={undoing || one.state === 'installed' ? undefined : (one.problem ?? true)}
        />
        <Result
          target={one.target}
          machines={one.target.kind === 'machine' ? [one.target.id] : []}
          at={at}
          effect={one.effect}
          broke={bad}
        />
      </div>
      <footer className={`up-foot${undoing ? ' going' : ''}`}>
        {undoing ? (
          <>
            <span className="up-takes left">Rolling back to {one.installed}…</span>
            <Tide count={Math.max(1, steps.length)} at={stageOf(steps)} />
          </>
        ) : back ? (
          <span className="up-takes left">
            <Icon name="check" size={16} className="good" /> Version {one.available} is skipped
          </span>
        ) : (
          <>
            {one.undo && may ? (
              <button type="button" className={`act${bad ? ' main' : ''}`} disabled={Boolean(busy)} onClick={again}>
                {busy ? 'Starting…' : sure ? 'Confirm rollback' : `Roll back to ${one.installed}`}
              </button>
            ) : (
              <span className="up-takes left">
                <Icon name={may ? 'undo' : 'lock'} size={16} />{' '}
                {may ? 'Rollback not supported' : 'No permission to roll back'}
              </span>
            )}
            {issue && (
              <button type="button" className="act" onClick={() => pushView({ name: 'fix', id: issue.id })}>
                View incident
              </button>
            )}
            <span className={`up-takes${fault ? ' stop' : sure ? ' look' : ''}`} role={fault ? 'alert' : undefined}>
              {fault ??
                (sure
                  ? 'Restores the version, not the data'
                  : one.undo && one.downtime !== null && one.downtime >= 1000
                    ? `About ${roughly(one.downtime, format)} of downtime`
                    : '')}
            </span>
          </>
        )}
      </footer>
    </article>
  );
}
