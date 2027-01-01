import { TextMorph } from '../components/arc/text-morph/text-morph';
import { useMay } from '../live/hooks';
import { saving, useBoards, usePage } from '../state/pages';
import { openView, useUi } from '../state/ui';
import { startEditing } from './Board';
import { PageName } from './PageName';
import { useHeadline } from './use-headline';

export function Headline() {
  const { board, widgets } = usePage();
  const boards = useBoards();
  const editing = useUi((now) => now.editing);
  const failed = saving.use((now) => now.failed);
  const may = useMay('pages');
  const { title, note, view, adds } = useHeadline(board?.name ?? 'Home', widgets, boards[0]?.id === board?.id);

  if (editing && board)
    return (
      <div className="headline">
        <h1 key={board.id}>
          <PageName name={board.name} />
        </h1>
        <p>{failed ? 'Not saved. Retrying…' : 'Drag to move. Drag a corner to resize.'}</p>
      </div>
    );
  const go = view ? () => openView(view) : (adds || !widgets.length) && may ? () => startEditing('add') : undefined;
  return (
    <div className="headline">
      <TextMorph as="h1">{title}</TextMorph>
      <p role={view ? undefined : 'status'}>
        {go ? (
          <button type="button" onClick={go}>
            {note}
          </button>
        ) : (
          note
        )}
      </p>
    </div>
  );
}
