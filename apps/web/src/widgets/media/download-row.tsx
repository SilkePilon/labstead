import { Working } from '../../dither/busy';
import { Meter } from '../../dither/charts';
import { ActionAct, Task, type TaskProps } from '../../ui/act';
import { useOffers } from '../machines/lib';
import { shortSpan } from '../short';
import { type Source, SourceChip } from '../source';
import { sortIcon } from './sorts';
import { type Download, isStuck } from './use-downloads';

const GREY = '#7c838b';
const words: Partial<Record<Download['state'], string>> = {
  stopped: 'Paused',
  scheduled: 'Queued',
  succeeded: 'Completed',
};
export function DownloadRow({
  load,
  source,
  wide,
  from,
  size,
  act,
  ...rest
}: { load: Download; source?: Source; wide?: boolean; from?: string; size?: number } & Pick<
  TaskProps,
  'go' | 'ref' | 'act'
>) {
  const offers = useOffers(load);
  const stuck = isStuck(load);
  const fix = stuck
    ? load.progress >= 100
      ? (offers.get('accept') ?? offers.get('replace'))
      : (offers.get('replace') ?? offers.get('accept'))
    : undefined;
  const running = load.state === 'running' && !stuck;
  const word = words[load.state] ?? (load.timeLeft === undefined ? undefined : shortSpan(load.timeLeft));
  return (
    <Task
      {...rest}
      lead={
        <SourceChip icon={sortIcon(load.type, 'download')} source={source} from={from} size={size}>
          {running && <Working />}
        </SourceChip>
      }
      title={load.name}
      note={stuck ? (load.problem ?? 'Failed') : load.note}
      tone={stuck ? 'warn' : load.state === 'stopped' ? 'off' : undefined}
      side={
        stuck ? undefined : (
          <span className="going">
            {wide && <Meter value={load.progress / 100} rows={3} tone={running ? undefined : GREY} />}
            {(wide || load.state === 'running' || load.state === 'stopped') && <b>{Math.floor(load.progress)}%</b>}
            {word && (wide || load.state !== 'stopped') && <span>{word}</span>}
          </span>
        )
      }
      act={
        <>
          {fix && <ActionAct action={fix} on={load} />}
          {act}
        </>
      }
    />
  );
}
