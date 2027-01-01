import { spanOf } from '../../state/boards';
import { ActionAct, opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { useOffers } from '../machines/lib';
import { Big, Empty, FootAct, Under } from '../parts';
import { fitOf } from '../short';
import { SourceFace } from '../source';
import { TodoRow } from './todo-row';
import { useTodos } from './use-todos';

export default function Todos({ id, size }: FaceProps) {
  const { list, late, today, state, sources } = useTodos();
  const [w, h] = spanOf(size);
  const first = list[0];
  const complete = useOffers(first).get('complete');
  const at = opener(id);
  const head = { icon: 'check', title: 'To do', only: sources.only } as const;
  if (!first) return <SourceFace {...head}>{state !== 'loading' && <Empty>Nothing to do</Empty>}</SourceFace>;
  const [count, word] = late ? [late, 'overdue'] : today ? [today, 'today'] : [list.length, 'open'];
  if (w === 1)
    return (
      <SourceFace {...head}>
        <Big value={count} unit={word} size={fitOf(count, word)} tone={late ? 'warn' : undefined} />
        <Under>{first.name}</Under>
        {complete && (
          <FootAct>
            <ActionAct key={first.id} action={complete} on={first} />
          </FootAct>
        )}
      </SourceFace>
    );
  const rows = h === 2 ? 5 : 2;
  return (
    <SourceFace {...head} aside={`${count} ${word}`}>
      <Tasks rows={rows}>
        {list.slice(0, rows).map((todo) => (
          <TodoRow
            key={todo.id}
            todo={todo}
            source={sources.many ? sources.of(todo) : undefined}
            {...at(todo.id, { name: 'todos' })}
          />
        ))}
      </Tasks>
    </SourceFace>
  );
}
