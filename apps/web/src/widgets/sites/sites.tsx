import { opener, rowsFor } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { SiteRow } from './site-row';
import { useSites } from './use-sites';

const ROWS = 5;
export default function Sites({ id }: FaceProps) {
  const { list, state, visitorsOf, errorsOf } = useSites();
  const at = opener(id);
  const down = list.filter((site) => site.state === 'down').length;
  if (!list.length)
    return (
      <Face icon="globe" title="Sites">
        {state !== 'loading' && <Empty>No sites found</Empty>}
      </Face>
    );
  return (
    <Face icon="globe" title="Sites" aside={down ? <span className="bad">{down} down</span> : 'All online'}>
      <ul className="sites tight" style={{ gridTemplateRows: `repeat(${rowsFor(ROWS, list.length)}, minmax(0, 1fr))` }}>
        {list.slice(0, ROWS).map((site) => (
          <SiteRow
            key={site.id}
            site={site}
            visitors={visitorsOf(site)}
            errors={errorsOf(site)}
            {...at(site.id, { name: 'site', id: site.id })}
          />
        ))}
      </ul>
    </Face>
  );
}
