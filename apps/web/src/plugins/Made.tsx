import { Mini } from '../board/Thumb';
import { useFormat } from '../format';
import { useList, useMay, useSettings } from '../live/hooks';
import { boardsNow, widgetsOf } from '../state/pages';
import { pushView, useUi } from '../state/ui';
import { Icon } from '../ui/icon';
import { recipeSizes } from '../widgets/registry';
import { and } from './words';

export function Made() {
  const made = useList('made');
  useList('boards');
  const format = useFormat();
  const cols = useUi((now) => now.cols);
  const may = useMay('pages');
  const on = useSettings().assistant.on;
  if (!made.length && !(on && may)) return <p className="none">No AI-generated widgets</p>;
  return (
    <ul className="made-list">
      {made.map(({ id, recipe, by, time, talk }) => {
        const size = recipeSizes[recipe.size] ?? '2x1';
        const where = boardsNow()
          .filter((board) => widgetsOf(board, cols).some((widget) => widget.kind === 'made' && widget.source === id))
          .map((board) => board.name);
        return (
          <li key={id}>
            <button
              type="button"
              className="made-item"
              aria-label={`Open ${recipe.title}`}
              onClick={() => pushView({ name: 'maker', id })}
            >
              <span className="made-look">
                <Mini
                  widget={{ id: `list-${id}`, kind: 'made', size: size === '2x2' ? '2x1' : size, source: id }}
                  scale={0.72}
                />
              </span>
              <span className="text">
                <b className="cut">{recipe.title}</b>
                {talk[0] && <span className="two">“{talk[0].ask}”</span>}
                <span className="cut">
                  {by}, {format.ago(time)}
                </span>
                <span className="cut">{where.length ? `On ${and.format(where)}` : 'Not on a page'}</span>
              </span>
            </button>
          </li>
        );
      })}
      {on && may && (
        <li>
          <button type="button" className="made-item new" onClick={() => pushView({ name: 'maker' })}>
            <Icon name="plus" size={20} />
            <b>Create widget</b>
          </button>
        </li>
      )}
    </ul>
  );
}
