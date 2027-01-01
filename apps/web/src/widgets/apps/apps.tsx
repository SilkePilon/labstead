import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ROW, GAP as SPACE } from '../../board/pack';
import { useItems, useMay } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { byAge } from '../../live/lab';
import { spanOf } from '../../state/boards';
import { openView, type View } from '../../state/ui';
import { Icon } from '../../ui/icon';
import { AppFace } from '../../ui/logo';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { squares } from './squares';

const TOP = 42;
const BOTTOM = 14;
type App = ItemOf<'app'>;
const troubles = { down: 'down', starting: 'busy', running: undefined, stopped: undefined } as const;
const words = { down: ' is down', starting: ' is starting', stopped: ' is stopped', running: '' } as const;
const first = (app: App) => Number(Boolean(app.link)) * 2;
const order = (a: App, b: App) => first(b) - first(a) || byAge(a, b);

export default function Apps({ id, size }: FaceProps) {
  const { items, state } = useItems('app');
  const apps = useMemo(() => [...items].sort(order), [items]);
  const install = useMay('install');
  const [over, setOver] = useState<string | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const [w, h] = spanOf(size);
  const [box, setBox] = useState({
    width: w * 151 + (w - 1) * SPACE - 32,
    height: h * ROW + (h - 1) * SPACE - TOP - BOTTOM,
  });

  useLayoutEffect(() => {
    const node = list.current!;
    const read = () =>
      setBox((old) =>
        old.width === node.clientWidth && old.height === node.clientHeight
          ? old
          : { width: node.clientWidth, height: node.clientHeight },
      );
    read();
    const watch = new ResizeObserver(read);
    watch.observe(node);
    return () => watch.disconnect();
  }, []);

  const { columns, rows } = squares(box.width, box.height, apps.length);
  const cells = columns * rows;
  const shown = apps.length <= cells ? apps : apps.slice(0, cells - 1);
  const more = apps.length - shown.length;
  const named = shown.find((app) => app.id === over);
  const down = apps.filter((app) => app.state === 'down').length;
  const starting = apps.filter((app) => app.state === 'starting').length;
  const open = (view: View, from: string) => (event: { stopPropagation: () => void }) => {
    event.stopPropagation();
    openView(view, `${id}/${from}`);
  };

  return (
    <Face
      icon="apps"
      title="Apps"
      aside={
        named ? (
          <span className={named.state === 'down' ? 'bad' : ''}>{named.name + words[named.state]}</span>
        ) : !apps.length ? undefined : down ? (
          `${down} down`
        ) : starting ? (
          `${starting} starting`
        ) : (
          'All running'
        )
      }
    >
      <ul
        ref={list}
        className="launcher"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        onPointerLeave={() => setOver(null)}
      >
        {shown.map((app) => (
          <li key={app.id}>
            <button
              type="button"
              className="app-card"
              data-state={troubles[app.state]}
              data-off={app.state === 'stopped' || undefined}
              aria-label={app.name + (app.state === 'down' ? ', down' : '')}
              onPointerEnter={() => setOver(app.id)}
              onFocus={() => setOver(app.id)}
              onBlur={() => setOver(null)}
              data-from={`${id}/${app.id}`}
              onClick={open({ name: 'app', id: app.id }, app.id)}
            >
              <AppFace name={app.logo} label={app.name} state={troubles[app.state]} />
            </button>
          </li>
        ))}
        {more > 0 && (
          <li>
            <button
              type="button"
              className="app-card rest"
              aria-label={`Show ${more} more apps`}
              onPointerEnter={() => setOver(null)}
              data-from={`${id}/more`}
              onClick={open({ name: 'apps' }, 'more')}
            >
              +{more}
            </button>
          </li>
        )}
        {install && cells > apps.length && apps.length > 0 && (
          <li>
            <button
              type="button"
              className="app-card rest"
              aria-label="Install app"
              onPointerEnter={() => setOver(null)}
              data-from={`${id}/store`}
              onClick={open({ name: 'store' }, 'store')}
            >
              <Icon name="plus" size={18} />
            </button>
          </li>
        )}
      </ul>
      {!apps.length && state === 'ready' && <Empty>No apps found</Empty>}
    </Face>
  );
}
