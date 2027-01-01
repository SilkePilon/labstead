import { useMemo } from 'react';
import { useFormat } from '../format';
import { useDoc, useEvery } from '../live/hooks';
import { type AnyItem, kindOf } from '../live/kinds';
import { pushView } from '../state/ui';
import { Icon, isIcon } from '../ui/icon';
import { Logo } from '../ui/logo';

const MOST = 18;
const LARGE = 3000;
const ofTime: ReadonlySet<string> = new Set(['event', 'change', 'build', 'issue', 'logError']);
const whole: ReadonlySet<string> = new Set(['app', 'machine']);

const pointsTo = (kind: string, to: string) =>
  Object.entries(kindOf(kind)?.fields ?? {}).flatMap(([field, info]) =>
    (info.type === 'ref' || info.type === 'refs') && info.kind === to ? [field] : [],
  );
function touches(one: AnyItem, item: AnyItem, fields: string[]) {
  if ((item.kind === 'app' && one.app === item.id) || (item.kind === 'machine' && one.machine === item.id)) return true;
  return fields.some((field) =>
    Array.isArray(one[field]) ? (one[field] as string[]).includes(item.id) : one[field] === item.id,
  );
}
const timeOf = (one: AnyItem) => Number(one.at ?? one.since ?? 0);

export interface RelatedGroup {
  kind: string;
  timed: boolean;
  list: AnyItem[];
}
export function useRelated(item: AnyItem, skip: readonly string[] = []): RelatedGroup[] {
  const standing = useDoc('kinds');
  const left = ['stat', ...skip].join();
  const kinds = useMemo(
    () =>
      (standing ?? [])
        .filter(
          ({ id, state, count }) =>
            state === 'ready' &&
            count > 0 &&
            count < LARGE &&
            !left.split(',').includes(id) &&
            (whole.has(item.kind) || pointsTo(id, item.kind).length),
        )
        .map(({ id }) => id),
    [standing, item.kind, left],
  );
  const all = useEvery(kinds);
  return useMemo(() => {
    const fields = new Map(kinds.map((kind) => [kind, pointsTo(kind, item.kind)]));
    const own = all.filter(
      (one) => !(one.kind === item.kind && one.id === item.id) && touches(one, item, fields.get(one.kind) ?? []),
    );
    return [...Map.groupBy(own, (one) => one.kind)].map(([kind, list]) => {
      const timed = ofTime.has(kind);
      return { kind, timed, list: timed ? [...list].sort((a, b) => timeOf(b) - timeOf(a)) : list };
    });
  }, [all, item, kinds]);
}

export function Pills({ kind: id, timed, list }: RelatedGroup) {
  const format = useFormat();
  const kind = kindOf(id)!;
  return (
    <section>
      <h3 className="sub">{kind.plural}</h3>
      <ul className="running">
        {list.slice(0, MOST).map((one) => (
          <li key={one.id}>
            <button type="button" className="pill" onClick={() => pushView({ name: id, id: one.id })}>
              {one.logo ? (
                <Logo name={one.logo} label={one.name} size={18} />
              ) : (
                isIcon(kind.icon) && <Icon name={kind.icon} size={15} />
              )}{' '}
              {one.name}
              {timed && timeOf(one) > 0 && <span className="quiet">{format.ago(timeOf(one))}</span>}
            </button>
          </li>
        ))}
        {list.length > MOST && (
          <li>
            <button type="button" className="pill" onClick={() => pushView({ name: 'list', id })}>
              {list.length - MOST} more
            </button>
          </li>
        )}
      </ul>
    </section>
  );
}
export const Related = ({ item, skip }: { item: AnyItem; skip?: readonly string[] }) =>
  useRelated(item, skip).map((group) => <Pills key={group.kind} {...group} />);
