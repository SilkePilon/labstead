import type { Settings } from '@labstead/protocol';
import { useState } from 'react';
import { useFormat } from '../format';
import { run } from '../live/call';
import { useDoc, useList, useMay, useSettings } from '../live/hooks';
import { providersOf } from '../live/kinds';
import { useInside } from '../live/session';
import { serverNow } from '../live/time';
import { PRODUCT } from '../name';
import { orderPages, useBoards } from '../state/pages';
import { pushView } from '../state/ui';
import { Act, Go } from '../ui/act';
import { Card, pickTurn, Words } from '../ui/card';
import { Field, Tabs } from '../ui/tabs';
import { Big, FootAct, Under } from '../widgets/parts';
import { save, useTyped } from './save';
import { ZoneMenu } from './ZoneMenu';

const MOST_PAGES = 6;
const currencies = ['€', '$', '£', 'kr'];
const ways: [id: Settings['save'], name: string, short: string, note: string][] = [
  ['direct', 'Directly', 'Directly', 'Kept in the history'],
  ['commit', 'Commit', 'Commit', 'Straight to the branch'],
  ['pull', 'Pull request', 'Pull', 'Merged after review'],
];

function Name() {
  const { name } = useSettings();
  const field = useTyped(name, (text) => text.trim() && text.trim() !== name && save({ name: text.trim() }));
  return (
    <Card icon="home" title="Name">
      <div className="card-field">
        <Field label="Name" value={field.text} onValueChange={(text) => field.type(text.slice(0, 30))} />
      </div>
    </Card>
  );
}

function FirstPage() {
  const boards = useBoards();
  const may = useMay('pages');
  const [order] = useState(() => boards.slice(0, MOST_PAGES).map(({ id }) => id));
  const pages = order.flatMap((id) => boards.find((board) => board.id === id) ?? []);
  const pick = (i: number) => {
    const first = pages[i]!;
    orderPages([first, ...boards.filter((board) => board !== first)].map(({ id }) => id));
  };
  return (
    <Card icon="arrange" title="First page" area="wide">
      <Big value={boards[0]?.name ?? 'None'} size={36} />
      {!may && <Under>Needs the permission “Edit pages”</Under>}
      {pages.length > 1 && (
        <Words
          label="First page"
          options={pages.map(({ name }, i) => [i, name])}
          value={pages.findIndex(({ id }) => id === boards[0]!.id)}
          off={!may}
          onPick={pick}
        />
      )}
    </Card>
  );
}

function Assistant() {
  const { on } = useSettings().assistant;
  return (
    <Card icon="ai" title="Assistant">
      <Big value={on ? 'On' : 'Off'} />
      {on && <Under>Proposes fixes</Under>}
      <Words
        label="Assistant"
        options={[
          [1, 'On'],
          [0, 'Off'],
        ]}
        value={on ? 1 : 0}
        onPick={(next) => save({ assistant: { on: Boolean(next) } })}
      />
    </Card>
  );
}

function SaveChanges() {
  const now = useSettings().save;
  useList('plugins');
  const git = providersOf('repo').length > 0;
  const [, name, , note] = ways.find(([id]) => id === now)!;
  return (
    <Card icon="file" title="Save changes">
      <Big value={name} size={24} />
      <Under>{git || now !== 'direct' ? note : 'Commits need a git plugin'}</Under>
      <div className="set-words">
        <Tabs
          size="sm"
          fill
          label="Save changes"
          options={ways.map(([value, , label]) => ({
            value,
            label,
            off: !git && value !== 'direct' && value !== now,
          }))}
          value={now}
          onValueChange={(value) => save({ save: value as Settings['save'] })}
        />
      </div>
    </Card>
  );
}

function Temperature() {
  const { temperature } = useSettings().units;
  return (
    <Card icon="temp" title="Temperature">
      <Big value={useFormat().temperature(52)} />
      <Under>{temperature === 'celsius' ? 'Celsius' : 'Fahrenheit'}</Under>
      <Words
        label="Temperature"
        options={[
          [0, '°C'],
          [1, '°F'],
        ]}
        value={temperature === 'celsius' ? 0 : 1}
        onPick={(next) => save({ units: { temperature: next ? 'fahrenheit' : 'celsius' } })}
      />
    </Card>
  );
}

const TEN = Date.UTC(2027, 0, 1, 22);
function Time() {
  const { clock } = useSettings().units;
  const sample = new Intl.DateTimeFormat(clock === 12 ? 'en-US' : 'en-GB', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: clock === 12,
    timeZone: 'UTC',
  }).format(TEN);
  return (
    <Card icon="clock" title="Time">
      <Big value={sample} size={30} />
      <Under>{clock}-hour clock</Under>
      <Words
        label="Time"
        options={[
          [24, '24-hour'],
          [12, '12-hour'],
        ]}
        value={clock}
        onPick={(next) => save({ units: { clock: next as 24 } })}
      />
    </Card>
  );
}

const readPrice = (text: string) => {
  const price = Number(text.replace(',', '.'));
  return text.trim() && price >= 0 && price <= 1000 ? price : null;
};
function Energy() {
  const { energyPrice, currency } = useSettings().units;
  const format = useFormat();
  const send = (text: string) => {
    const price = readPrice(text);
    if (price !== null && price !== energyPrice) void save({ units: { energyPrice: price } });
  };
  const field = useTyped(String(energyPrice), send);
  const signs = currencies.includes(currency) ? currencies : [...currencies.slice(0, 3), currency];
  const shown = readPrice(field.text);
  return (
    <Card icon="power" title="Energy price">
      <div className="card-field">
        <Field
          label="Price per kWh"
          value={field.text}
          onTurn={(steps) =>
            field.type(Math.max(0, Math.min(1000, ((shown ?? energyPrice) * 100 + steps) / 100)).toFixed(2))
          }
          onValueChange={field.type}
        />
      </div>
      <Under tone={shown === null ? 'warn' : undefined}>
        {shown === null ? 'Not a number' : `${format.price(shown)} per kWh`}
      </Under>
      <Words
        label="Currency"
        options={signs.map((sign, i) => [i, sign])}
        value={signs.indexOf(currency)}
        onPick={(i) => save({ units: { currency: signs[i]! } })}
      />
    </Card>
  );
}

function Zone() {
  const { timeZone } = useSettings().units;
  const format = useFormat();
  const place = timeZone.split('/').at(-1)!.replaceAll('_', ' ');
  return (
    <Card icon="earth" title="Time zone">
      <Big value={place} size={24} />
      <Under>{format.clock(serverNow())}</Under>
      <div className="zone-act">
        <ZoneMenu value={timeZone} onPick={(next) => save({ units: { timeZone: next } })} />
      </div>
    </Card>
  );
}

const switched: [number, string][] = [
  [1, 'On'],
  [0, 'Off'],
];
function Metrics() {
  const { metrics } = useSettings();
  const pick = (next: number) => save({ metrics: Boolean(next) });
  return (
    <Card icon="chart" title="Metrics" onTurn={pickTurn(switched, metrics ? 1 : 0, pick)}>
      <Big value={metrics ? 'On' : 'Off'} />
      <Under>{metrics ? 'Prometheus at /metrics' : 'For Prometheus'}</Under>
      <Words label="Metrics" options={switched} value={metrics ? 1 : 0} onPick={pick} />
    </Card>
  );
}

function WebsiteIcons() {
  const { icons } = useSettings();
  const pick = (next: number) => save({ icons: Boolean(next) });
  return (
    <Card icon="globe" title="Website icons" onTurn={pickTurn(switched, icons ? 1 : 0, pick)}>
      <Big value={icons ? 'On' : 'Off'} />
      <Under>For apps without a logo</Under>
      <Words label="Website icons" options={switched} value={icons ? 1 : 0} onPick={pick} />
    </Card>
  );
}

function Version() {
  const version = useInside((boot) => boot.version, '');
  const waiting = useList('waiting').find(({ target }) => target.kind === 'site');
  const updates = useDoc('updates');
  return (
    <Card icon="update" title={PRODUCT}>
      <Big value={version} size={30} />
      <Under>{waiting ? `${waiting.available} available` : updates?.busy ? 'Checking…' : 'No update found'}</Under>
      <FootAct>
        {waiting ? (
          <Go main label="Review update" run={() => pushView({ name: 'updates', id: waiting.id })} />
        ) : (
          <Act id="site-check" label="Check for updates" done="Checked" start={() => run('updates.check', {})} />
        )}
      </FootAct>
    </Card>
  );
}

export function General() {
  return (
    <div className="set-board">
      <Name />
      <FirstPage />
      <Assistant />
      <SaveChanges />
      <Temperature />
      <Time />
      <Energy />
      <Zone />
      <Metrics />
      <WebsiteIcons />
      <Version />
    </div>
  );
}
