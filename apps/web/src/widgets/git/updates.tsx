import type { Waiting } from '@labstead/protocol';
import { type Ref, useMemo, useState } from 'react';
import { Bars } from '../../dither/charts';
import { useFormat, useMinute } from '../../format';
import { run } from '../../live/call';
import { useCall, useMay } from '../../live/hooks';
import { serverNow } from '../../live/time';
import { spanOf } from '../../state/boards';
import { openView } from '../../state/ui';
import { Go, opener, Task, Tasks } from '../../ui/act';
import { AppMark } from '../../ui/logo';
import { Step } from '../../ui/step';
import { useAsk } from '../../updates/ask';
import { Mark, NeedIcons, RED } from '../../updates/Marks';
import { DAYS, daysOf } from '../../updates/past-days';
import { groupOf, type Plan, usePlan } from '../../updates/plan';
import { useDoing } from '../../updates/use-doing';
import { usePast } from '../../updates/use-past';
import { whenText } from '../../updates/words';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot, FootAct, Under } from '../parts';

const DAY = 86_400_000;
const GREY = '#7c838b';
const MARKS = 6;

function Install({ plan, brief }: { plan: Plan; brief?: boolean }) {
  const { ready, of } = plan;
  const { ask, busy, fault } = useAsk();
  const running = of('running').length > 0;
  return (
    <button
      type="button"
      className="act main"
      disabled={!ready.length || Boolean(busy)}
      title={fault}
      onClick={(event) => {
        event.stopPropagation();
        void ask('all', () => run('updates.install', { ids: ready.map(({ id }) => id), when: 'now' }));
      }}
    >
      {busy
        ? 'Starting…'
        : fault
          ? 'Retry'
          : ready.length
            ? `Install ${ready.length} now`
            : running
              ? 'Installing…'
              : brief
                ? 'All installed'
                : 'All scheduled updates installed'}
    </button>
  );
}

function Row({ one, from, go, ref }: { one: Waiting; from: string; go: () => void; ref?: Ref<HTMLLIElement> }) {
  const doing = useDoing(one);
  const group = groupOf(one);
  const done = group === 'done';
  return (
    <Task
      ref={ref}
      go={go}
      lead={
        <Mark
          target={one.target}
          size={36}
          grade={group === 'failed' ? 'stop' : group === 'self' || done ? 'ok' : one.grade}
          busy={Boolean(doing)}
          done={done}
          from={from}
        />
      }
      title={one.target.name}
      note={
        doing ?? (done ? 'Installed' : group === 'failed' ? 'Failed' : <Step from={one.installed} to={one.available} />)
      }
      side={doing || done ? undefined : <NeedIcons list={one.needs} />}
    />
  );
}

function useDays() {
  const format = useFormat();
  const { data } = usePast();
  return useMemo(() => daysOf(data ?? [], format), [data, format]);
}

function Paused({ id, small, other }: { id: string; small: boolean; other: string }) {
  const service = useCall('updates.others', {}).data?.find((one) => one.id === other);
  const days = useDays();
  const open = () => openView({ name: 'updates' }, id);
  const name = service?.name ?? other.charAt(0).toUpperCase() + other.slice(1).replaceAll('-', ' ');
  return (
    <Face icon="update" title="Updates" aside={small ? undefined : 'Paused'}>
      <div className="up-paused">
        <AppMark name={service ? service.logo : other} label={name} size={40} />
        <span className="text">
          <b className="cut">{name}</b>
          <span className="cut">Still active</span>
        </span>
      </div>
      {small ? (
        <FootAct>
          <Go label="Switch" run={open} />
        </FootAct>
      ) : (
        <>
          <div className="corner-act">
            <Go label="Switch" main run={open} />
          </div>
          <Bars
            className="days"
            top={Math.max(5, ...days.map(({ good }) => good)) + 1}
            stacks={days.map(({ good }, i) => ({ key: String(i), parts: [{ value: good, tone: GREY }] }))}
          />
        </>
      )}
    </Face>
  );
}

export default function Updates({ id, size }: FaceProps) {
  const plan = usePlan();
  const [w] = spanOf(size);
  return plan.other ? (
    <Paused id={id} small={w === 1} other={plan.other} />
  ) : (
    <Active id={id} size={size} plan={plan} />
  );
}
function Active({ id, size, plan }: Pick<FaceProps, 'id' | 'size'> & { plan: Plan }) {
  const format = useFormat();
  useMinute();
  const may = useMay('updates');
  const { look, self, ready, done, failed, batch, of, state, checked } = plan;
  const days = useDays();
  const [hover, setHover] = useState<number | null>(null);
  const [w, h] = spanOf(size);
  const at = opener(id);
  const running = of('running').length;
  const first = self.find(({ plannedAt }) => plannedAt !== null);
  const soon = first && whenText(first, serverNow(), format);
  const week = days.slice(-7).reduce((sum, { good }) => sum + good, 0);
  const note = running
    ? `${running} installing`
    : failed.length
      ? `${failed.length} failed`
      : self.length && soon
        ? `${self.length} ${/^\d/.test(soon) ? `at ${soon}` : soon.toLowerCase()}`
        : ready.length
          ? `${ready.length} ready`
          : week
            ? `${week} this week`
            : undefined;
  const bad = failed.length > 0 && !running;
  const waiting = [...new Set([...batch, ...failed, ...look, ...ready])];
  const isNew = days.every(({ good, bad: wrong }) => !good && !wrong);
  if (h === 1) {
    const day = hover === null ? undefined : days[hover]!;
    return (
      <Face
        icon="update"
        title="Updates"
        aside={
          w === 1 ? undefined : day ? (
            `${format.day(serverNow() - (DAYS - 1 - hover!) * DAY)}, ${day.good + day.bad}`
          ) : bad ? (
            <span className="bad">{note}</span>
          ) : (
            note
          )
        }
      >
        <Big value={state === 'loading' ? '–' : look.length} unit="to review" />
        {w === 1 ? (
          <>
            <Under tone={bad ? 'bad' : undefined}>
              {state === 'loading'
                ? plan.unsure
                  ? 'Checking…'
                  : ''
                : (note ?? (look.length ? 'None scheduled' : plan.left ? 'Checking…' : 'All up to date'))}
            </Under>
            <FootAct>
              <Go
                label={look.length || bad ? 'Review' : 'View history'}
                run={() => openView({ name: 'updates', tab: look.length || bad ? 'pending' : 'history' }, id)}
              />
            </FootAct>
          </>
        ) : (
          <>
            {may && (ready.length > 0 || running > 0) && (
              <div className="corner-act">
                <Install plan={plan} brief />
              </div>
            )}
            {isNew && waiting.length > 0 && (
              <div className="marks">
                {waiting.slice(0, MARKS).map((one) => (
                  <Mark key={one.id} target={one.target} size={34} />
                ))}
                {waiting.length > MARKS && <span>+{waiting.length - MARKS}</span>}
              </div>
            )}
            {plan.unsure && <Foot left="Checking…" />}
            {isNew && !waiting.length && state === 'ready' && (
              <Foot
                left={
                  plan.left
                    ? `Checking ${plan.left} more…`
                    : checked === null
                      ? 'All up to date'
                      : `Checked ${format.past(checked)}`
                }
              />
            )}
            {!isNew && !plan.unsure && (
              <Bars
                className="days"
                top={Math.max(5, ...days.map((one) => one.good + one.bad)) + 1}
                hover={hover}
                onHover={setHover}
                stacks={days.map((one, i) => ({
                  key: String(i),
                  parts: [
                    { value: one.bad, tone: RED },
                    { value: one.good, tone: 'tint' },
                  ],
                }))}
              />
            )}
          </>
        )}
      </Face>
    );
  }
  const shown = [...new Set([...batch, ...failed, ...look, ...ready, ...done])].slice(0, 4);
  return (
    <Face icon="update" title="Updates" aside={bad ? <span className="bad">{note}</span> : note}>
      <Tasks rows={4} foot={may}>
        {shown.map((one) => (
          <Row key={one.id} one={one} {...at(one.id, { name: 'updates', id: one.id })} />
        ))}
      </Tasks>
      {!shown.length && (state !== 'loading' || plan.unsure) && (
        <Empty>{plan.unsure ? 'Checking…' : 'All apps up to date'}</Empty>
      )}
      {may && shown.length > 0 && (
        <FootAct>
          <Install plan={plan} />
        </FootAct>
      )}
    </Face>
  );
}
