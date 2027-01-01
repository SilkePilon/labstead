import { useMemo, useState } from 'react';
import { Spans } from '../../dither/spans';
import { spanOf } from '../../state/boards';
import { openView } from '../../state/ui';
import type { FaceProps } from '../kit';
import { Big, Empty, Face, Foot } from '../parts';
import { type DayAt, Services, spanOfDays, useUptime, viewOfCheck } from './services';

const SHOWN = [4, 10] as const;
export default function Uptime({ id, size }: FaceProps) {
  const [w, h] = spanOf(size);
  const { rows, down, share, dayText, period } = useUptime(w === 1 ? undefined : SHOWN[h - 1]);
  const [over, setOver] = useState<DayAt>(null);
  const everyone = useMemo(
    () => [
      spanOfDays(
        rows[0]
          ? rows[0].days.map((_, i) =>
              rows.reduce<number | null>(
                (low, row) => (row.days[i] === null ? low : Math.min(low ?? 100, row.days[i]!)),
                null,
              ),
            )
          : [],
        down > 0,
      ),
    ],
    [rows, down],
  );
  if (!rows.length)
    return (
      <Face icon="activity" title="Uptime">
        <Empty>No services yet</Empty>
      </Face>
    );
  if (w === 1)
    return (
      <Face icon="activity" title="Uptime">
        <Big
          value={share === null ? '–' : share >= 99.95 ? '100' : share.toFixed(1)}
          unit={share === null ? undefined : '%'}
        />
        <Spans rows={everyone} className="bar" />
        <Foot
          left={
            <span className={down ? 'bad' : ''}>
              {down ? `${down} of ${rows.length} down` : `All ${rows.length} up`}
            </span>
          }
        />
      </Face>
    );
  return (
    <Face icon="activity" title="Uptime" aside={over && rows[over[0]] ? dayText(over) : period}>
      <Services
        rows={rows}
        at={over}
        onAt={setOver}
        from={id}
        className={rows.every(({ check, app }) => check.logo || app?.logo) ? 'tight' : 'named'}
        onPick={(row) => openView(viewOfCheck(row.check), `${id}/${row.check.id}`)}
      />
    </Face>
  );
}
