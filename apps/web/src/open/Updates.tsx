import { useEffect, useState } from 'react';
import { useFormat } from '../format';
import { keepPlace, type View } from '../state/ui';
import { Icon } from '../ui/icon';
import { Tabs } from '../ui/tabs';
import { HistoryList, HistoryPane } from '../updates/History';
import { PendingList } from '../updates/List';
import { Pane } from '../updates/Pane';
import { usePlan } from '../updates/plan';
import { RulesTab } from '../updates/Rules';
import { TakeOver } from '../updates/Switch';
import { useAllPast } from '../updates/use-past';
import { firstTracked, useTracked, VersionList, VersionPane } from '../updates/Versions';
import { Frame } from './Sheet';
import '../updates/updates.css';

const thin = matchMedia('(max-width: 760px)');
function useThin() {
  const [is, set] = useState(thin.matches);
  useEffect(() => {
    const read = () => set(thin.matches);
    thin.addEventListener('change', read);
    return () => thin.removeEventListener('change', read);
  }, []);
  return is;
}
const lead = <Icon name="update" size={18} />;
const tabs = [
  { value: 'pending', label: 'Pending' },
  { value: 'history', label: 'History' },
  { value: 'versions', label: 'Versions' },
  { value: 'rules', label: 'Rules' },
];

export default function Updates(props: View) {
  const { other } = usePlan();
  if (other)
    return (
      <Frame className="up-off" lead={lead} title="Updates" note="Paused">
        <TakeOver id={other} />
      </Frame>
    );
  return <Pages {...props} />;
}

function Pages({ id, tab: first }: View) {
  const format = useFormat();
  const plan = usePlan();
  const past = useAllPast();
  const tracked = useTracked();
  const narrow = useThin();
  const [tab, setTab] = useState(tabs.some(({ value }) => value === first) ? first! : 'pending');
  const [pick, setPick] = useState<string | null>(id ?? null);
  useEffect(() => keepPlace({ tab, id: pick ?? undefined }));
  const go = (to: string, next: string | null = null) => {
    setTab(to);
    setPick(next);
  };
  const near = <T extends { id: string }>(list: readonly T[], start: T | undefined) =>
    list.find((one) => one.id === pick) ?? (narrow ? undefined : start);
  const one = near(plan.all, plan.batch[0] ?? plan.failed[0] ?? plan.look[0] ?? plan.ready[0] ?? plan.all[0]);
  const done = near(past.list, past.list[0]);
  const item = near(tracked.list, firstTracked(tracked.list));
  useEffect(() => {
    if (!narrow && tab === 'pending' && one && !plan.all.some((known) => known.id === pick)) setPick(one.id);
  }, [narrow, tab, one?.id, pick]);

  const empty = (state: string, text: string, fault?: string) => (
    <p className="none up-empty">
      {state === 'loading'
        ? plan.unsure
          ? 'Checking…'
          : 'Loading…'
        : state === 'lost'
          ? (fault ?? 'No connection')
          : text}
    </p>
  );
  const checked = plan.left
    ? `Checking ${plan.left} more…`
    : plan.checked
      ? `Checked ${format.past(plan.checked)}`
      : undefined;
  const body = {
    pending: plan.all.length ? (
      <>
        {!(narrow && one) && <PendingList plan={plan} pick={one?.id ?? null} onPick={setPick} />}
        {one && <Pane key={one.id} one={one} plan={plan} onPick={setPick} />}
      </>
    ) : (
      empty(plan.state, plan.left ? `Checking ${plan.left} more…` : 'All apps up to date')
    ),
    history: past.list.length ? (
      <>
        {!(narrow && done) && <HistoryList past={past} pick={done?.id ?? null} onPick={setPick} />}
        {done && <HistoryPane key={done.id} one={done} />}
      </>
    ) : (
      empty(past.state, 'No updates installed yet', past.fault)
    ),
    versions: tracked.list.length ? (
      <>
        {!(narrow && item) && <VersionList list={tracked.list} pick={item?.id ?? null} onPick={setPick} />}
        {item && <VersionPane key={item.id} one={item} onOpen={() => go('pending', item.update)} />}
      </>
    ) : (
      empty(tracked.state, 'No versions tracked yet', tracked.fault)
    ),
    rules: <RulesTab plan={plan} />,
  }[tab];
  const deep = narrow && Boolean({ pending: one, history: done, versions: item }[tab]);
  return (
    <Frame
      className="up"
      lead={lead}
      title="Updates"
      note={
        plan.state === 'loading'
          ? undefined
          : plan.look.length
            ? `${plan.look.length} to review`
            : plan.all.some(({ state }) => state === 'scheduled' || state === 'ready')
              ? 'Nothing to review'
              : (checked ?? 'Up to date')
      }
      bar={<Tabs label="Updates" options={tabs} value={tab} onValueChange={(next) => go(next)} />}
    >
      {deep && (
        <button type="button" className="up-back" onClick={() => setPick(null)}>
          <Icon name="back" size={16} weight={2} /> Back
        </button>
      )}
      {body}
    </Frame>
  );
}
