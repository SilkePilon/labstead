import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { useItems } from '../../live/hooks';
import type { ItemOf } from '../../live/kinds';
import { ActionAct } from '../../ui/act';
import type { FaceProps } from '../kit';
import { AMBER, RED, useOffers } from '../machines/lib';
import { Big, Empty, Face, Foot, Under } from '../parts';
import { shortSpan } from '../short';

export type Printer = ItemOf<'printer'>;
export const LOW_SUPPLY = 20;
export const stateOfPrinter = ({ state, type, problem }: Printer) =>
  state === 'failed' || problem
    ? 'Stopped'
    : state === 'offline'
      ? 'Offline'
      : state === 'running'
        ? 'Printing'
        : type === 'threeD' && state === 'succeeded'
          ? 'Done'
          : 'Ready';
export const suppliesOf = ({ supplies = [] }: Printer) => [...supplies].sort((a, b) => a.left - b.left);
export function usePrinterControl(printer: Printer | undefined) {
  const offers = useOffers(printer);
  return printer?.state === 'running' ? offers.get('pause') : printer?.job ? offers.get('resume') : undefined;
}
export default function PrinterCard({ size, source }: FaceProps) {
  const format = useFormat();
  const { items, state } = useItems('printer');
  const printer =
    source === undefined
      ? (items.find((one) => one.state === 'running') ?? items[0])
      : items.find(({ id }) => id === source);
  const control = usePrinterControl(printer);
  const small = size === '1x1';
  if (!printer)
    return (
      <Face icon="box" title="Printer">
        {state !== 'loading' && <Empty>No printers found</Empty>}
      </Face>
    );
  const word = stateOfPrinter(printer);
  const bad = word === 'Stopped';
  const busy = printer.progress !== undefined && printer.job !== undefined;
  const [low] = suppliesOf(printer);
  const supply = low && (
    <span className={low.left < LOW_SUPPLY ? 'warn-text' : undefined}>
      {low.name} {format.percent(low.left)}
    </span>
  );
  const left = printer.timeLeft === undefined ? undefined : `${shortSpan(printer.timeLeft)} left`;
  return (
    <Face icon="box" title={printer.name} aside={small || !busy ? undefined : word}>
      {busy ? (
        <Big value={Math.floor(printer.progress!)} unit="%" tone={bad ? 'bad' : undefined} />
      ) : (
        <Big value={word} size={small ? 32 : 36} tone={bad ? 'bad' : undefined} />
      )}
      {!small && control && (
        <div className="corner-act">
          <ActionAct key={control.id} action={control} on={printer} />
        </div>
      )}
      {busy ? (
        <Meter value={printer.progress! / 100} tone={bad ? RED : undefined} className="bar" />
      ) : bad ? (
        <Under tone="bad">{printer.problem ?? 'Failed'}</Under>
      ) : (
        low && <Meter value={low.left / 100} tone={low.left < LOW_SUPPLY ? AMBER : undefined} className="bar" />
      )}
      {small ? (
        <Foot left={busy ? (left ?? printer.job) : supply} />
      ) : (
        <Foot left={busy ? printer.job : supply} right={busy ? left : undefined} />
      )}
    </Face>
  );
}
