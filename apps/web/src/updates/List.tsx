import type { Waiting } from '@labstead/protocol';
import { AnimatePresence, motion } from 'motion/react';
import { type Ref, useEffect, useRef } from 'react';
import { useFormat } from '../format';
import { run } from '../live/call';
import { useMay } from '../live/hooks';
import { serverNow } from '../live/time';
import { Icon } from '../ui/icon';
import { Step } from '../ui/step';
import { useAsk } from './ask';
import { Mark, NeedIcons } from './Marks';
import { groupOf, names, order, type Plan } from './plan';
import { useDoing } from './use-doing';
import { whenText } from './words';

export function useInView(pick: string | null) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' });
  }, [pick]);
  return list;
}
export const slide = { type: 'spring', visualDuration: 0.42, bounce: 0 } as const;

function InstallAll({ list }: { list: Waiting[] }) {
  const { ask, busy, fault } = useAsk();
  return (
    <button
      type="button"
      className="up-all"
      disabled={Boolean(busy)}
      title={fault}
      onClick={() => ask('all', () => run('updates.install', { ids: list.map(({ id }) => id), when: 'now' }))}
    >
      {busy ? 'Starting…' : fault ? 'Retry' : list.length > 1 ? `Install ${list.length} now` : 'Install now'}
    </button>
  );
}

export function PendingList({ plan, pick, onPick }: { plan: Plan; pick: string | null; onPick: (id: string) => void }) {
  const may = useMay('updates');
  const place = plan.all.find(({ id }) => id === pick);
  const box = useInView(`${pick} ${place ? groupOf(place) : ''}`);
  return (
    <motion.div layoutScroll ref={box} className="up-list flat">
      <AnimatePresence initial={false} mode="popLayout">
        {order.flatMap((group) => {
          const list = plan.of(group);
          const fine = list.filter(({ grade }) => grade === 'ok');
          if (!list.length) return [];
          return [
            <motion.h3
              key={`group-${group}`}
              layout="position"
              transition={slide}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.12 } }}
              className="sub"
              data-group={names[group]}
            >
              {names[group]} <span className="tab">{list.length}</span>
              {may && (group === 'ok' || group === 'self') && fine.length > 0 && <InstallAll list={fine} />}
            </motion.h3>,
            ...list.map((one) => <Line key={one.id} one={one} on={one.id === pick} onPick={() => onPick(one.id)} />),
          ];
        })}
      </AnimatePresence>
    </motion.div>
  );
}

function Line({
  one,
  on,
  onPick,
  ref,
}: {
  one: Waiting;
  on: boolean;
  onPick: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  const format = useFormat();
  const group = groupOf(one);
  const doing = useDoing(one);
  const done = group === 'done';
  const failed = group === 'failed';
  const calm = group === 'skipped' || group === 'self' || group === 'back' || done;
  const when = group === 'self' ? whenText(one, serverNow(), format) : undefined;
  return (
    <motion.button
      ref={ref}
      layout="position"
      transition={slide}
      exit={{ opacity: 0, x: -18, transition: { duration: 0.22 } }}
      type="button"
      className="up-line"
      data-in={names[group]}
      aria-current={on}
      onClick={onPick}
    >
      <Mark
        target={one.target}
        size={38}
        grade={failed ? 'stop' : calm ? 'ok' : one.grade}
        busy={Boolean(doing)}
        done={done}
      />
      <span className="text">
        <b className="cut">{one.target.name}</b>
        {doing ? <span className="cut">{doing}</span> : <Step from={one.installed} to={one.available} />}
      </span>
      {!doing && !done && !failed && group !== 'skipped' && group !== 'back' && <NeedIcons list={one.needs} />}
      {failed && (
        <span role="img" aria-label="Failed" className="need stop">
          <Icon name="failed" size={16} />
        </span>
      )}
      {done && (
        <span role="img" aria-label="Installed" className="up-tick">
          <Icon name="check" size={17} weight={2.2} />
        </span>
      )}
      {(when || (done && one.installedAt)) && (
        <span className="up-when tab">{done ? format.clock(one.installedAt!) : when}</span>
      )}
    </motion.button>
  );
}
