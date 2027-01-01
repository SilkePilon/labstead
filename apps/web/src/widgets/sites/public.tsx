import { useFormat } from '../../format';
import { spanOf } from '../../state/boards';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { ActEach } from '../offers';
import { Big, Empty, Face, Under } from '../parts';
import { OpenMark, OpenRow } from './public-row';
import { usePublic } from './use-public';

const MARKS = [4, 6] as const;
export default function Public({ id, size }: FaceProps) {
  const format = useFormat();
  const { list, idle, closable, state } = usePublic();
  const [w, h] = spanOf(size);
  const at = opener(id);
  const head = { icon: 'lock', title: 'Public apps' } as const;
  if (!list.length) return <Face {...head}>{state !== 'loading' && <Empty>No public apps</Empty>}</Face>;
  if (h === 2)
    return (
      <Face {...head} aside={format.plural(list.length, 'app')}>
        <Tasks rows={5}>
          {list.slice(0, 5).map((one) => (
            <OpenRow
              key={one.id}
              one={one}
              closable={closable(one)}
              {...at(one.id, one.app ? { name: 'app', id: one.app } : { name: 'route', id: one.routes[0]!.id })}
            />
          ))}
        </Tasks>
      </Face>
    );
  const known = list.some(({ usedAt }) => usedAt !== undefined);
  const word = idle.length ? `${idle.length} unused` : known ? 'All in use' : '';
  const marks = (idle.length ? idle : w === 1 ? [] : list).slice(0, MARKS[w - 1]);
  if (w === 1)
    return (
      <Face {...head}>
        <Big value={list.length} unit={list.length === 1 ? 'app' : 'apps'} />
        <Under>{word}</Under>
        <div className="marks">
          {marks.map((one) => (
            <OpenMark key={one.id} one={one} size={26} />
          ))}
        </div>
      </Face>
    );
  const routes = idle.flatMap(closable);
  return (
    <Face {...head}>
      <Big value={list.length} unit={list.length === 1 ? 'app' : 'apps'} />
      {routes.length > 0 && (
        <div className="corner-act">
          <ActEach
            id="unused"
            action="makePrivate"
            on={routes}
            label={`Make ${idle.length} private`}
            done="Private"
            sure
          />
        </div>
      )}
      <div className="idle">
        {marks.map((one) => (
          <OpenMark key={one.id} one={one} size={30} />
        ))}
        {idle.length > 0 || known ? <span className="cut">{idle.length ? 'Unused' : 'All in use'}</span> : null}
      </div>
    </Face>
  );
}
