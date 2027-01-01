import { Meter } from '../../dither/charts';
import { useFormat } from '../../format';
import { ActionAct, Chip, Task, type TaskProps } from '../../ui/act';
import { AppMark } from '../../ui/logo';
import { AMBER, type App, useOffers } from '../machines/lib';
import type { Forecast, Volume } from './use-volumes';

export const logoOf = (volume: Volume, apps: Map<string, App>) =>
  volume.logo ?? apps.get(volume.app ?? volume.apps?.[0] ?? '')?.logo;
export const VolumeMark = ({
  volume,
  apps,
  from,
  size,
}: {
  volume: Volume;
  apps: Map<string, App>;
  from?: string;
  size?: number;
}) => {
  const logo = logoOf(volume, apps);
  return logo ? (
    <AppMark name={logo} label={volume.name} from={from} size={size} />
  ) : (
    <Chip icon="database" from={from} size={size} />
  );
};
export function Expand({ one, brief }: { one: Forecast; brief?: boolean }) {
  const format = useFormat();
  const expand = useOffers(one.volume).get('expand');
  if (!expand || one.to === undefined) return null;
  return (
    <ActionAct
      action={expand}
      on={one.volume}
      input={{ size: one.to }}
      label={brief ? 'Expand' : `Expand to ${format.bytes(one.to)}`}
      done="Expanded"
    />
  );
}
export function VolumeRow({
  one,
  apps,
  brief,
  from,
  size,
  ...rest
}: { one: Forecast; apps: Map<string, App>; brief?: boolean; from?: string; size?: number } & Pick<
  TaskProps,
  'go' | 'ref'
>) {
  const format = useFormat();
  const { volume, used, size: total, soon } = one;
  const may = useOffers(volume).has('expand') && one.to !== undefined;
  const act = may && (one.fullIn !== undefined || !brief);
  return (
    <Task
      {...rest}
      lead={<VolumeMark volume={volume} apps={apps} from={from} size={size} />}
      title={volume.name}
      note={one.note}
      tone={soon ? 'warn' : undefined}
      side={
        brief ? (
          act ? undefined : (
            format.bytes(Math.max(0, total - used))
          )
        ) : (
          <span className="going">
            <Meter value={used / total} rows={3} tone={soon ? AMBER : undefined} />
            <span>
              {format.bytes(used)} of {format.bytes(total)}
            </span>
          </span>
        )
      }
      act={act ? <Expand one={one} brief={brief} /> : undefined}
    />
  );
}
