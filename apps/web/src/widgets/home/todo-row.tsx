import { useFormat } from '../../format';
import { ActionAct, Task, type TaskProps } from '../../ui/act';
import { useOffers } from '../machines/lib';
import { type Source, SourceChip } from '../source';
import { dueText, isLate, type Todo, todoIcon } from './use-todos';

export function TodoRow({
  todo,
  source,
  from,
  size,
  ...rest
}: { todo: Todo; source?: Source; from?: string; size?: number } & Pick<TaskProps, 'go' | 'ref'>) {
  const format = useFormat();
  const complete = useOffers(todo).get('complete');
  const due = dueText(todo, format);
  const place = todo.count === undefined ? todo.place : format.plural(todo.count, 'item');
  const late = isLate(todo);
  const end =
    todo.type === 'warranty'
      ? `Warranty ${late ? 'ended' : 'ends'}`
      : todo.type === 'expiry' && (late ? 'Expired' : 'Expires');
  const note = complete ? [due, place] : [end, place];
  return (
    <Task
      {...rest}
      lead={<SourceChip icon={todoIcon(todo)} source={source} from={from} size={size} />}
      title={todo.name}
      note={note.filter(Boolean).join(', ')}
      tone={late ? 'warn' : undefined}
      side={complete ? undefined : due}
      act={complete && <ActionAct action={complete} on={todo} />}
    />
  );
}
