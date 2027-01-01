import { useState } from 'react';
import { Bars, Meter } from '../dither/charts';
import { useFormat } from '../format';
import { Chip, Task, Tasks } from '../ui/act';
import { Icon, type IconName } from '../ui/icon';
import { useGrid } from '../widgets/machines/use-grid';
import { Frame } from './Sheet';

const sources: Record<string, [name: string, icon: IconName, tone: string]> = {
  wind: ['Wind', 'wind', '#8fd3ff'],
  solar: ['Solar', 'sun', '#e9c46a'],
  water: ['Hydro', 'drop', '#5b9bd5'],
  biomass: ['Biomass', 'leaf', '#5fb98d'],
  nuclear: ['Nuclear', 'atom', '#8d7ce0'],
  gas: ['Gas', 'gas', '#7c838b'],
  coal: ['Coal', 'crash', '#565c63'],
  oil: ['Oil', 'drop', '#6b5d52'],
  other: ['Other', 'power', '#7c838b'],
};
export default function Grid() {
  const format = useFormat();
  const [hover, setHover] = useState<number | null>(null);
  const { grid, state, hours, stacks, best, ahead, hourText } = useGrid();
  if (!grid)
    return (
      <Frame loading={state === 'loading'} lead={<Icon name="leaf" size={18} />} title="Renewable energy">
        <p className="none">{state === 'loading' ? 'Loading…' : 'No grid data'}</p>
      </Frame>
    );
  const share = hover === null ? grid.renewable : hours[hover]?.share;
  const mix = [...(grid.mix ?? [])].filter((one) => one.share >= 0.5).sort((a, b) => b.share - a.share);
  const peak = Math.max(1, ...mix.map((one) => one.share)) * 1.2;
  const facts = [
    grid.carbon !== undefined && `${Math.round(grid.carbon)} g CO₂ per kWh`,
    hours.length > 1 && `${ahead ? 'Peak' : 'Highest'} at ${hourText(best)}`,
  ];
  return (
    <Frame
      lead={<Icon name="leaf" size={18} />}
      title="Renewable energy"
      note={[grid.region && `Grid in ${grid.region}`, ahead ? 'Next 24 hours' : 'Last 24 hours']
        .filter(Boolean)
        .join(', ')}
    >
      <div className="figure">
        <p className="big tab">
          {share === null || share === undefined ? '–' : Math.round(share)}%<small>renewable</small>
        </p>
        <p className="figure-line">{hover === null ? facts.filter(Boolean).join('. ') : hourText(hover)}</p>
      </div>
      <Bars
        className="chart short bars"
        top={Math.max(60, ...hours.map((hour) => hour.share ?? 0)) * 1.04}
        stacks={stacks}
        hover={hover}
        onHover={setHover}
      />
      <div className="axis tab" aria-hidden>
        {hours.map(
          ({ at }, i) =>
            i % 6 === 0 && (
              <span key={at} style={{ left: `${((i + 0.5) / hours.length) * 100}%` }}>
                {hourText(i)}
              </span>
            ),
        )}
      </div>
      {mix.length > 0 && (
        <>
          <h3 className="sub">Current mix</h3>
          <Tasks open className="slim">
            {mix.map((one) => {
              const [name, icon, tone] = sources[one.source] ?? sources.other!;
              return (
                <Task
                  key={one.source}
                  lead={<Chip icon={icon} size={30} />}
                  title={name}
                  side={
                    <span className="going long">
                      <Meter value={one.share / peak} rows={3} tone={tone} />
                      <b>{format.percent(Math.round(one.share))}</b>
                    </span>
                  }
                />
              );
            })}
          </Tasks>
        </>
      )}
    </Frame>
  );
}
