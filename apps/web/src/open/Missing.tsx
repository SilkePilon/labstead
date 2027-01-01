import type { Ref } from 'react';
import { useFormat } from '../format';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { isOut, MissingRow, useMissing, useRemedy, type Wanted } from '../widgets/media/missing-row';
import { ActEach, useOfferOf } from '../widgets/offers';
import type { Source } from '../widgets/source';
import { useMany } from './many';
import { RowMenu } from './row-menu';
import { Frame } from './Sheet';

function Row({ item, source, ref }: { item: Wanted; source?: Source; ref?: Ref<HTMLLIElement> }) {
  const remedy = useRemedy(item);
  const rest = ['search', 'accept', 'skip'].filter((id) => id !== remedy?.id && (isOut(item) || id === 'skip'));
  return <MissingRow ref={ref} item={item} source={source} full act={<RowMenu item={item} actions={rest} />} />;
}
export default function Missing() {
  const format = useFormat();
  const { list, out, state, sources } = useMissing();
  const offerOf = useOfferOf();
  const many = useMany(list, 'missing items', ({ name, reason = '' }) => `${name} ${reason}`);
  const last = Math.max(0, ...list.map(({ searchedAt = 0 }) => searchedAt));
  const search = out.filter((item) => offerOf(item, 'search'));
  return (
    <Frame
      loading={state === 'loading'}
      lead={<Icon name="search" size={18} />}
      title="Missing"
      note={last ? `Last search ${format.past(last)}` : undefined}
      actions={
        search.length > 1 && <ActEach id="missing" action="search" on={search} label="Search all" done="Searched" />
      }
      bar={many.bar}
    >
      <Tasks open>
        {many.list.map((item) => (
          <Row key={item.id} item={item} source={sources.many ? sources.of(item) : undefined} />
        ))}
      </Tasks>
      {!list.length && state !== 'loading' && <p className="none">No missing items</p>}
      {many.end}
    </Frame>
  );
}
