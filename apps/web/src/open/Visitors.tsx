import { useState } from 'react';
import { useFormat } from '../format';
import { Icon } from '../ui/icon';
import { useAudience } from '../widgets/sites/use-sites';
import { Globe, TopPages } from './audience';
import { Frame } from './Sheet';
import { type Span, SpanTabs, useVisitorFigure } from './visitor-figure';

export default function Visitors() {
  const format = useFormat();
  const { list, state, countries, pages, today, online } = useAudience();
  const [span, setSpan] = useState<Span>('day');
  const ids = list.filter(({ visitors }) => visitors !== undefined).map(({ id }) => id);
  const { figure, chart, loading } = useVisitorFigure({ ids, span, today });
  return (
    <Frame
      loading={state === 'loading' || loading}
      lead={<Icon name="earth" size={18} />}
      title="Visitors"
      note={[
        list.length === 1 ? list[0]!.name : list.length && `All ${list.length} sites`,
        online !== undefined && `${format.count(online)} online`,
      ]
        .filter(Boolean)
        .join(', ')}
      actions={ids.length > 0 && <SpanTabs value={span} onPick={setSpan} />}
    >
      {list.length ? (
        <>
          <Globe countries={countries}>{figure}</Globe>
          {chart}
          <TopPages pages={pages} single={list.length === 1} />
        </>
      ) : (
        state !== 'loading' && <p className="none">No sites found</p>
      )}
    </Frame>
  );
}
