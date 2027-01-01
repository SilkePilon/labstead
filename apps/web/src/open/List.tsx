import { useMemo, useState } from 'react';
import { useFormat, useMinute } from '../format';
import { useItems } from '../live/hooks';
import { type AnyItem, kindOf } from '../live/kinds';
import { pushView, type View } from '../state/ui';
import { Icon, isIcon } from '../ui/icon';
import { ItemMark, toneOf } from '../ui/mark';
import { Find } from '../ui/tabs';
import { briefOf } from './brief';
import { Frame } from './Sheet';

const MANY = 12;
const MOST = 400;
export default function List({ id = '' }: View) {
  const format = useFormat();
  useMinute();
  const kind = kindOf(id);
  const { items, state } = useItems(id);
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const list = useMemo(
    () =>
      (items as readonly AnyItem[])
        .filter((item) => item.name.toLowerCase().includes(words))
        .sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })),
    [items, words],
  );
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name={isIcon(kind?.icon) ? kind.icon : 'layers'} size={18} />}
      title={kind?.plural ?? 'Items'}
      note={items.length ? format.plural(items.length, 'item') : undefined}
      bar={
        items.length > MANY ? (
          <Find label={`Search ${kind?.plural.toLowerCase() ?? 'items'}`} value={find} onValueChange={setFind} />
        ) : undefined
      }
    >
      <ul className="app-grid">
        {list.slice(0, MOST).map((item) => {
          return (
            <li key={item.id}>
              <button type="button" className="item" onClick={() => pushView({ name: id, id: item.id })}>
                <span className="lead">
                  <ItemMark item={item} size={42} />
                </span>
                <span className="text">
                  <b className="cut">{item.name}</b>
                  <span className={`cut${toneOf(item) === 'bad' ? ' bad' : ''}`}>{briefOf(item, format, 1)}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {!list.length && state !== 'loading' && (
        <p className="none">
          {find ? `No results for “${find}”` : `No ${kind?.plural.toLowerCase() ?? 'items'} found`}
        </p>
      )}
    </Frame>
  );
}
