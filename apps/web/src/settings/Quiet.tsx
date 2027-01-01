import { useState } from 'react';
import { useSettings } from '../live/hooks';
import { Switch } from '../ui/light';
import { Field } from '../ui/tabs';
import { save, useTyped } from './save';

const first = { from: '23:00', to: '07:00' };
const DAY = 24 * 60;
const STEP = 30;
const minutesOf = (text: string) => {
  const [, hours, minutes = '00'] = /^(\d{1,2})(?:[:.]?([0-5]\d))?$/.exec(text.trim()) ?? [];
  return hours && Number(hours) < 24 ? Number(hours) * 60 + Number(minutes) : null;
};
const clockOf = (minutes: number) =>
  [Math.floor(minutes / 60), minutes % 60].map((part) => String(part).padStart(2, '0')).join(':');

function Hour({ label, value, onPick }: { label: string; value: string; onPick: (value: string) => void }) {
  const field = useTyped(value, (text) => {
    const minutes = minutesOf(text);
    if (minutes !== null && clockOf(minutes) !== value) onPick(clockOf(minutes));
  });
  return (
    <Field
      label={label}
      value={field.text}
      onValueChange={field.type}
      onTurn={(steps) => field.type(clockOf(((minutesOf(field.text) ?? 0) + steps * STEP + DAY) % DAY))}
    />
  );
}

export function Quiet() {
  const { quiet } = useSettings().alerts;
  const [last, setLast] = useState(quiet ?? first);
  const put = (next: typeof quiet) => {
    if (next) setLast(next);
    void save({ alerts: { quiet: next } });
  };
  return (
    <section className="watch-now watch-quiet">
      <label className="watch-switch">
        <span className="text">
          <b>Quiet hours</b>
          {quiet && <span>Alerts are sent afterwards</span>}
        </span>
        <Switch checked={quiet !== null} onCheckedChange={(on) => put(on ? last : null)} aria-label="Quiet hours" />
      </label>
      {quiet && (
        <div className="watch-hours">
          <Hour label="From" value={quiet.from} onPick={(from) => put({ ...quiet, from })} />
          <span>to</span>
          <Hour label="To" value={quiet.to} onPick={(to) => put({ ...quiet, to })} />
        </div>
      )}
    </section>
  );
}
