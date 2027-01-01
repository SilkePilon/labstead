import type { Ref } from 'react';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import { type AnyItem, actionsFor, type ItemOf, pluginOf } from '../../live/kinds';
import { pushView } from '../../state/ui';
import { ActionAct, Chip, Task, Tasks } from '../../ui/act';
import { Icon } from '../../ui/icon';

export type Pull = ItemOf<'pullRequest'>;
export const checkWords = { running: 'Checks running', passed: 'Checks passed', failed: 'Checks failed' } as const;
const checkIcons = { running: 'clock', passed: 'check', failed: 'failed' } as const;
export const Checks = ({ pull }: { pull: Pull }) =>
  pull.checks ? (
    <span
      role="img"
      className={`need ${pull.checks === 'failed' ? 'stop' : pull.checks === 'passed' ? 'tint' : 'ok'}`}
      aria-label={checkWords[pull.checks]}
      title={checkWords[pull.checks]}
    >
      <Icon name={checkIcons[pull.checks]} size={16} />
    </span>
  ) : null;

function useOpenPulls() {
  const { items } = useItems('pullRequest');
  return items.filter(({ state }) => state === 'pending').sort((a, b) => (b.openedAt ?? 0) - (a.openedAt ?? 0));
}
function Row({ pull, repo, ref }: { pull: Pull; repo?: string; ref?: Ref<HTMLLIElement> }) {
  const format = useFormat();
  const merge = actionsFor(pull as unknown as AnyItem).find(({ id }) => id === 'merge');
  return (
    <Task
      ref={ref}
      go={() => pushView({ name: 'pullRequest', id: pull.id })}
      lead={<Chip icon="pull" />}
      title={pull.name}
      note={[repo, pull.author].filter(Boolean).join(', ')}
      side={
        <span className="going">
          {pull.openedAt && format.age(pull.openedAt)}
          <Checks pull={pull} />
        </span>
      }
      act={
        merge && pull.checks === 'passed' ? <ActionAct action={{ ...merge, confirm: 'yes' }} on={pull} /> : undefined
      }
    />
  );
}
export function Pulls() {
  const list = useOpenPulls();
  const repos = useItems('repo').items;
  if (!list.length) return null;
  const isMerge = list.every(({ from }) => pluginOf(from[0]?.plugin ?? '')?.pulls === 'merge request');
  return (
    <>
      <h3 className="sub">
        {isMerge ? 'Merge' : 'Pull'} requests <span>{list.length} open</span>
      </h3>
      <Tasks open>
        {list.map((pull) => (
          <Row key={pull.id} pull={pull} repo={repos.find(({ id }) => id === pull.repo)?.name ?? pull.repo} />
        ))}
      </Tasks>
    </>
  );
}
