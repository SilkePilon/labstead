import { useFormat } from '../../format';
import type { FaceProps } from '../kit';
import { shortDay } from '../media/releases';
import { Big, Empty, Foot, Under } from '../parts';
import { SourceFace } from '../source';
import { useMeals } from './use-todos';

const ROWS = 2;
export default function Meals({ size }: FaceProps) {
  const format = useFormat();
  const { list, state, sources } = useMeals();
  const first = list[0];
  const head = { icon: 'kitchen', title: 'Meals', only: sources.only } as const;
  if (!first) return <SourceFace {...head}>{state !== 'loading' && <Empty>No meals planned</Empty>}</SourceFace>;
  if (size === '1x1')
    return (
      <SourceFace {...head}>
        <Big value={shortDay(first.dueAt!, format)} size={34} />
        <Under>{first.name}</Under>
        <Foot left={first.place} />
      </SourceFace>
    );
  return (
    <SourceFace {...head} aside={`${list.length} planned`}>
      <ul className="agenda brief" style={{ gridTemplateRows: `repeat(${ROWS}, 1fr)` }}>
        {list.slice(0, ROWS).map((meal) => (
          <li key={meal.id}>
            <span className="date">
              <span>{shortDay(meal.dueAt!, format)}</span>
              <b className="tab">{format.date(meal.dueAt!).split(' ')[0]}</b>
            </span>
            <span className="text">
              <b className="cut">{meal.name}</b>
              <span className="cut">{meal.place}</span>
            </span>
          </li>
        ))}
      </ul>
    </SourceFace>
  );
}
