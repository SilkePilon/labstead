import { useMemo } from 'react';
import { useFormat } from '../../format';
import { briefError } from '../../lib/brief';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { spanOf } from '../../state/boards';
import type { View } from '../../state/ui';
import { Chip, opener, Task, Tasks } from '../../ui/act';
import { ItemMark } from '../../ui/mark';
import type { FaceProps } from '../kit';
import { useById } from '../machines/lib';
import { Big, Empty, Face, Foot, Under } from '../parts';

type LogError = ItemOf<'logError'>;
const byCount = (a: LogError, b: LogError) => b.count - a.count || b.lastAt - a.lastAt;
const viewOf = ({ id, app }: LogError): View =>
  app ? { name: 'app', id: app, tab: 'logs' } : { name: 'logError', id };

export default function Logs({ id, size }: FaceProps) {
  const format = useFormat();
  const { items, state } = useItems('logError');
  const apps = useById('app');
  const list = useMemo(() => items.filter(({ count }) => count > 0).sort(byCount), [items]);
  const [w, h] = spanOf(size);
  const at = opener(id);
  const [first] = list;
  if (!first)
    return (
      <Face icon="bug" title="Log errors">
        {state !== 'loading' && <Empty>No errors in logs</Empty>}
      </Face>
    );
  const total = list.reduce((sum, { count }) => sum + count, 0);
  const nameOf = ({ app, name }: LogError) => (app && apps.get(app)?.name) || name;
  if (w === 1)
    return (
      <Face icon="bug" title="Log errors">
        <Big value={format.count(total)} unit="today" />
        <Under>{nameOf(first)}</Under>
        <Foot left={`${list.length} unique`} />
      </Face>
    );
  const rows = h === 2 ? 5 : 2;
  const airy = h === 1 || list.length <= 3;
  return (
    <Face icon="bug" title="Log errors" aside={`${list.length} unique`}>
      <Tasks rows={rows} className={airy ? 'airy long' : undefined}>
        {list.slice(0, rows).map((one) => {
          const app = one.app ? apps.get(one.app) : undefined;
          const { from, go } = at(one.id, viewOf(one));
          return (
            <Task
              key={one.id}
              go={go}
              lead={app ? <ItemMark item={app} from={from} calm /> : <Chip icon="bug" from={from} />}
              title={briefError(one.name)}
              note={airy && app ? undefined : nameOf(one)}
              side={`${format.count(one.count)}×`}
            />
          );
        })}
      </Tasks>
    </Face>
  );
}
