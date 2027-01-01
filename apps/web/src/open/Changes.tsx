import { useMemo, useState } from 'react';
import { Button } from '../components/arc/button/button';
import { useFormat, useMinute } from '../format';
import { safeLink } from '../lib/safe-link';
import { useWork } from '../live/action';
import { run } from '../live/call';
import { useItems, useMay } from '../live/hooks';
import type { ItemOf } from '../live/kinds';
import { pushView, type View } from '../state/ui';
import { ActFace } from '../ui/act';
import { Icon } from '../ui/icon';
import { Step } from '../ui/step';
import { Filter } from '../widgets/git/Filter';
import { ChangeMark } from '../widgets/git/marks';
import { Pulls } from '../widgets/git/Pulls';
import { type Change, titleOf, undoOf, useChanges } from '../widgets/git/use-changes';
import { Frame } from './Sheet';
import './git.css';

const PAGE = 50;
function Undo({ change, id }: { change: Change; id: string }) {
  const work = useWork(`undo ${change.app} ${id}`, () => run('apps.undo', { id: change.app!, change: id }));
  return (
    <>
      {work.phase === 'failed' && (
        <span className="bad change-fault cut" role="alert" title={work.fault}>
          {work.fault}
        </span>
      )}
      <ActFace work={work} label="Roll back" done="Rolled back" sure />
    </>
  );
}

function Row({
  change,
  app,
  issue,
  may,
  on,
  aligned,
}: {
  change: Change;
  app: ItemOf<'app'> | undefined;
  issue?: string;
  may: boolean;
  on: boolean;
  aligned: boolean;
}) {
  const format = useFormat();
  const undo = undoOf(change);
  const safe = safeLink(change.link);
  return (
    <div className="row change" data-on={on || undefined}>
      <ChangeMark change={change} app={app} />
      <span className="text">
        <b className="cut">{titleOf(change, app)}</b>
        <span className="cut">
          {issue ? (
            <span className="bad">Caused an outage</span>
          ) : change.before && change.after ? (
            <>
              <Step from={change.before} to={change.after} />
              {change.author && `, ${change.author}`}
            </>
          ) : (
            change.author
          )}
        </span>
      </span>
      <time className="quiet tab">{format.clock(change.at)}</time>
      {change.commit &&
        (safe ? (
          <a className="change-hash" href={safe} target="_blank" rel="noreferrer">
            <code>{change.commit.slice(0, 7)}</code>
          </a>
        ) : (
          <code>{change.commit.slice(0, 7)}</code>
        ))}
      {issue ? (
        <Button size="sm" onClick={() => pushView({ name: 'fix', id: issue })}>
          Review fix
        </Button>
      ) : change.undoneAt ? (
        <span className="change-end">Rolled back</span>
      ) : may && undo ? (
        <Undo change={change} id={undo} />
      ) : (
        aligned && <span className="change-end" />
      )}
    </div>
  );
}

const tally = (list: readonly Change[], keyOf: (change: Change) => string | undefined) => {
  const counts = new Map<string, number>();
  for (const change of list) {
    const key = keyOf(change);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1]);
};
export default function Changes({ id }: View) {
  const format = useFormat();
  useMinute();
  const may = useMay('change');
  const { list, state, appOf, broke } = useChanges();
  const repos = useItems('repo').items;
  const [app, setApp] = useState<string>();
  const [who, setWho] = useState<string>();
  const [most, setMost] = useState(PAGE);
  const shown = useMemo(
    () => list.filter((change) => (!app || change.app === app) && (!who || change.author === who)),
    [list, app, who],
  );
  const days = Map.groupBy(shown.slice(0, most), ({ at }) => format.dayKey(at));
  const nameOf = (time: number) =>
    format.daysFrom(time) > -2 ? format.day(time) : `${format.weekday(time)} ${format.longDate(time)}`;
  const aligned = broke.size > 0 || (may && list.some((change) => undoOf(change) || change.undoneAt));
  const places = [...new Set(list.flatMap(({ repo, branch }) => (repo ? [`${repo} ${branch ?? ''}`] : [])))];
  const repo = places.length === 1 ? repos.find((one) => one.id === list[0]!.repo) : undefined;
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="commit" size={18} />}
      title="Changes"
      note={repo ? `${repo.name}${list[0]!.branch ? `, ${list[0]!.branch}` : ''}` : undefined}
      actions={
        list.length > 1 && (
          <Filter
            groups={[
              {
                label: 'App',
                every: 'All apps',
                value: app,
                onPick: setApp,
                list: tally(list, (change) => change.app).map(([one, count]) => ({
                  id: one,
                  name: appOf(list.find((change) => change.app === one)!)?.name ?? one,
                  count,
                })),
              },
              {
                label: 'Author',
                every: 'All authors',
                value: who,
                onPick: setWho,
                list: tally(list, ({ author }) => author).map(([one, count]) => ({ id: one, name: one, count })),
              },
            ]}
          />
        )
      }
    >
      {!app && !who && <Pulls />}
      {[...days].map(([day, own]) => (
        <section key={day}>
          <h3 className="sub">{nameOf(own[0]!.at)}</h3>
          <div className="rows">
            {own.map((change) => (
              <Row
                key={change.id}
                change={change}
                app={appOf(change)}
                issue={broke.get(change.id)?.id}
                may={may}
                on={change.id === id}
                aligned={aligned}
              />
            ))}
          </div>
        </section>
      ))}
      {shown.length > most && (
        <button type="button" className="rows-more" onClick={() => setMost(most + PAGE)}>
          Show older changes
        </button>
      )}
      {!shown.length && state !== 'loading' && (
        <p className="none">
          {list.length
            ? 'No changes match this filter'
            : state === 'lost'
              ? 'No connection'
              : 'No changes in the last 30 days'}
        </p>
      )}
    </Frame>
  );
}
