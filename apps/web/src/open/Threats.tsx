import { useState } from 'react';
import { Bars } from '../dither/charts';
import { HOUR, useFormat, useMinute } from '../format';
import { pushView } from '../state/ui';
import { Tasks } from '../ui/act';
import { Icon } from '../ui/icon';
import { Logo } from '../ui/logo';
import { attackStacks, ThreatRow, useThreats } from '../widgets/network/threat-row';
import { useMany } from './many';
import { Frame } from './Sheet';

export default function Threats() {
  const format = useFormat();
  useMinute();
  const [hover, setHover] = useState<number | null>(null);
  const { list, guards, sources, loading, blocked, listed, isCounted, attacks, hours, from, trouble } = useThreats();
  const many = useMany(list, 'addresses', ({ name, reason = '', country = '' }) => `${name} ${reason} ${country}`);
  const { only } = sources;
  const facts: [string, number | undefined][] = [
    ['Blocked now', blocked],
    ['On block lists', listed],
  ];
  return (
    <Frame
      loading={loading}
      lead={only?.logo ? <Logo name={only.logo} label={only.name} size={22} /> : <Icon name="shield" size={18} />}
      title="Blocked addresses"
      note={
        trouble ? (
          <span className={trouble.state === 'down' ? 'bad' : 'warn-text'}>{trouble.problem ?? 'Down'}</span>
        ) : (
          only?.name
        )
      }
      bar={many.bar}
    >
      {isCounted && !many.words && (
        <>
          <div className="figure">
            <p className="big tab">
              {format.count(hover === null ? attacks : hours[hover]!)}
              <small>attacks</small>
            </p>
            <p className="figure-line">
              {hover === null
                ? 'Last 24 hours'
                : `Between ${format.clock(from + hover * HOUR)} and ${format.clock(from + (hover + 1) * HOUR)}`}
            </p>
          </div>
          <Bars className="chart low" stacks={attackStacks(hours)} hover={hover} onHover={setHover} />
        </>
      )}
      {guards.length > 0 && !many.words && (
        <dl className="facts">
          {facts
            .filter(([, value]) => value !== undefined)
            .map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{format.count(value!)}</dd>
              </div>
            ))}
        </dl>
      )}
      <Tasks open>
        {many.list.map((threat) => (
          <ThreatRow key={threat.id} threat={threat} full go={() => pushView({ name: 'threat', id: threat.id })} />
        ))}
      </Tasks>
      {!list.length && !loading && <p className="none">No blocked addresses</p>}
      {many.end}
    </Frame>
  );
}
