import { useFormat } from '../format';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { TodoRow } from '../widgets/home/todo-row';
import { useMeals, useTodos } from '../widgets/home/use-todos';
import { useMany } from './many';
import { Frame } from './Sheet';

export default function Todos() {
  const format = useFormat();
  const { list, late, state, sources } = useTodos();
  const meals = useMeals();
  const many = useMany(list, 'to-dos', ({ name, place = '' }) => `${name} ${place}`);
  const isEmpty = !list.length && !meals.list.length;
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="check" size={18} />}
      title="To do"
      note={late ? `${late} overdue` : list.length ? format.plural(list.length, 'item') : undefined}
      bar={many.bar}
    >
      <Tasks open>
        {many.list.map((todo) => (
          <TodoRow key={todo.id} todo={todo} source={sources.many ? sources.of(todo) : undefined} />
        ))}
      </Tasks>
      {many.end}
      {!many.words && meals.list.length > 0 && (
        <section>
          <h3 className="sub">Meals</h3>
          <Tasks open>
            {meals.list.map((meal) => (
              <TodoRow key={meal.id} todo={meal} source={meals.sources.many ? meals.sources.of(meal) : undefined} />
            ))}
          </Tasks>
        </section>
      )}
      {isEmpty && state !== 'loading' && <p className="none">Nothing to do</p>}
    </Frame>
  );
}
