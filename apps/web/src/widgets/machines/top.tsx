import { spanOf } from '../../state/boards';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { TopRow } from './top-row';
import { peakOf, useTop } from './use-top';

export default function Top({ id, size, style }: FaceProps) {
  const by = style === 'cpu' ? 'cpu' : 'memory';
  const [, h] = spanOf(size);
  const count = h === 2 ? 7 : 3;
  const { list, line, over, state } = useTop(by);
  const shown = list.slice(0, count);
  const peak = peakOf(shown, by);
  const at = opener(id);
  return (
    <Face
      icon={by}
      title={by === 'cpu' ? 'Top CPU usage' : 'Top memory usage'}
      aside={by === 'cpu' ? 'Share of one core' : line && `Line: ${line}`}
    >
      <Tasks rows={count} flat>
        {shown.map((one) => (
          <TopRow
            key={one.app.id}
            one={one}
            by={by}
            peak={peak}
            over={over(one)}
            size={28}
            {...at(one.app.id, { name: 'app', id: one.app.id, tab: 'settings' })}
          />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <Empty>No apps running</Empty>}
    </Face>
  );
}
