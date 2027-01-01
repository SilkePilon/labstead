import { Meter } from '../dither/charts';
import { useFormat } from '../format';
import { useItems } from '../live/hooks';
import type { AnyItem } from '../live/kinds';
import type { View } from '../state/ui';
import { ActionAct, Chip } from '../ui/act';
import { Icon } from '../ui/icon';
import { LOW_SUPPLY, stateOfPrinter, suppliesOf, usePrinterControl } from '../widgets/home/printer';
import { AMBER, RED, useOffers } from '../widgets/machines/lib';
import { shortSpan } from '../widgets/short';
import { ActionButton } from './ask';
import { Frame } from './Sheet';

export default function PrinterView({ id }: View) {
  const format = useFormat();
  const { items, state } = useItems('printer');
  const printer = id ? items.find((one) => one.id === id) : (items.find((one) => one.state === 'running') ?? items[0]);
  const control = usePrinterControl(printer);
  const cancel = useOffers(printer).get('cancel');
  if (!printer)
    return (
      <Frame loading={state === 'loading'} lead={<Icon name="box" size={18} />} title="Printer">
        <p className="none">{state === 'loading' ? 'Loading…' : 'Printer not found'}</p>
      </Frame>
    );
  const word = stateOfPrinter(printer);
  const bad = word === 'Stopped';
  const supplies = suppliesOf(printer);
  const busy = printer.job !== undefined && printer.progress !== undefined;
  return (
    <Frame
      lead={<Chip icon="box" size={42} />}
      title={printer.name}
      note={<span className={bad ? 'bad' : undefined}>{bad ? (printer.problem ?? word) : word}</span>}
      actions={control && <ActionAct key={control.id} action={control} on={printer} />}
      foot={busy && cancel && <ActionButton action={cancel} item={printer as object as AnyItem} />}
    >
      {busy && (
        <div className="print-job">
          <p className="big tab">
            {Math.floor(printer.progress!)}
            <small>%</small>
          </p>
          <p className="print-words">
            <b className="cut">{printer.job}</b>
            <span>{printer.timeLeft === undefined ? '' : `${shortSpan(printer.timeLeft)} left`}</span>
          </p>
          <Meter value={printer.progress! / 100} tone={bad ? RED : undefined} />
        </div>
      )}
      {supplies.length > 0 && (
        <>
          <h3 className="sub">Supplies</h3>
          <ul className="rank open tab">
            {supplies.map(({ name, left }) => (
              <li key={name}>
                <span className="cut">{name}</span>
                <Meter value={left / 100} tone={left < LOW_SUPPLY ? AMBER : undefined} rows={3} />
                <b>{format.percent(left)}</b>
              </li>
            ))}
          </ul>
        </>
      )}
      {!busy && !supplies.length && <p className="none">No print job</p>}
    </Frame>
  );
}
