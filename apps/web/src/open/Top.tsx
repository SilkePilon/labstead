import { useState } from 'react';
import { pushView, type View } from '../state/ui';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Tabs } from '../ui/tabs';
import { TopRow } from '../widgets/machines/top-row';
import { peakOf, useTop } from '../widgets/machines/use-top';
import { Frame } from './Sheet';

const PAGE = 40;
export default function Top({ tab }: View) {
  const [by, setBy] = useState<'memory' | 'cpu'>(tab === 'cpu' ? 'cpu' : 'memory');
  const [most, setMost] = useState(PAGE);
  const { list, line, over, state } = useTop(by);
  const peak = peakOf(list.slice(0, most), by);
  const note =
    by === 'cpu'
      ? 'Share of one core'
      : line === 'limit'
        ? 'Apps restart at the limit'
        : line === 'requested'
          ? 'Apps above their request are evicted first'
          : undefined;
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name={by} size={18} />}
      title="Top consumers"
      note={note}
      actions={
        <Tabs
          size="sm"
          label="Sort by"
          options={[
            { value: 'memory', label: 'Memory' },
            { value: 'cpu', label: 'CPU' },
          ]}
          value={by}
          onValueChange={(value) => setBy(value as 'cpu')}
        />
      }
    >
      <Tasks open className="slim">
        {list.slice(0, most).map((one) => (
          <TopRow
            key={one.app.id}
            one={one}
            by={by}
            peak={peak}
            over={over(one)}
            size={30}
            go={() => pushView({ name: 'app', id: one.app.id, tab: 'settings' })}
          />
        ))}
      </Tasks>
      {list.length > most && (
        <p className="none">
          <button type="button" className="act" onClick={() => setMost((now) => now + PAGE)}>
            Show more
          </button>
        </p>
      )}
      {!list.length && state !== 'loading' && <p className="none">No apps running</p>}
    </Frame>
  );
}
