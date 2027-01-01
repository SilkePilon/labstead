import { Bars } from '../../dither/charts';
import { useFormat } from '../../format';
import { opener, Tasks } from '../../ui/act';
import type { FaceProps } from '../kit';
import { Big, Empty, Under } from '../parts';
import { SourceFace } from '../source';
import { attackStacks, ThreatRow, useThreats } from './threat-row';

const SHORT = 12;
const ROWS = 2;

export default function Threats({ id, size }: FaceProps) {
  const format = useFormat();
  const { list, guards, sources, loading, blocked, isCounted, attacks, hours, trouble } = useThreats();
  const at = opener(id);
  const head = { icon: 'shield', title: 'Blocked addresses', only: sources.only } as const;
  const isSmall = size === '1x1';
  if (!list.length && !guards.length)
    return <SourceFace {...head}>{!loading && <Empty>No attack protection found</Empty>}</SourceFace>;
  if (trouble?.state === 'down')
    return (
      <SourceFace {...head}>
        <Big value="Down" size={36} tone="bad" />
        <Under>{trouble.name}</Under>
      </SourceFace>
    );
  if (isSmall || !list.length)
    return (
      <SourceFace {...head} title={isSmall ? 'Blocked' : head.title}>
        <Big value={format.count(blocked)} unit={isSmall ? undefined : 'blocked'} />
        {isSmall && <Under>{isCounted ? format.plural(attacks, 'attack') : 'addresses'}</Under>}
        {isCounted && (
          <Bars
            className={isSmall ? 'days short' : 'days'}
            stacks={attackStacks(isSmall ? hours.slice(-SHORT) : hours)}
          />
        )}
      </SourceFace>
    );
  return (
    <SourceFace
      {...head}
      aside={trouble ? <span className="warn-text">{trouble.problem ?? 'Degraded'}</span> : format.count(blocked)}
    >
      <Tasks rows={ROWS}>
        {list.slice(0, ROWS).map((threat) => (
          <ThreatRow key={threat.id} threat={threat} {...at(threat.id, { name: 'threat', id: threat.id })} />
        ))}
      </Tasks>
    </SourceFace>
  );
}
