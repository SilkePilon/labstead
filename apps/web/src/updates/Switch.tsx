import type { OtherUpdater } from '@labstead/protocol';
import { Tooltip } from '../components/arc/tooltip/tooltip';
import { Working } from '../dither/busy';
import { listed } from '../lib/listed';
import { useWork } from '../live/action';
import { run } from '../live/call';
import { useCall, useItems, useMay } from '../live/hooks';
import { closeView } from '../state/ui';
import { Chip } from '../ui/act';
import { Icon, type IconName, isIcon } from '../ui/icon';
import { Light, useGlow } from '../ui/light';
import { AppMark } from '../ui/logo';

const low = (u: number, v: number) => 0.1 + 0.58 * v * v * (0.7 + 0.3 * Math.cos((u - 0.5) * 3));
const Points = ({ list }: { list: { icon: string; text: string }[] }) => (
  <span className="keeper-points">
    {list.map(({ icon, text }) => (
      <span key={text}>
        <Icon name={isIcon(icon) ? icon : 'check'} size={15} /> <span className="cut">{text}</span>
      </span>
    ))}
  </span>
);

export function Services({
  other,
  site,
  busy,
  onPick,
}: {
  other: OtherUpdater;
  site: boolean;
  busy: boolean;
  onPick: () => void;
}) {
  const look = useGlow(low);
  const charts = useItems('update').items.some(({ type }) => type === 'chart');
  const own: { icon: IconName; text: string }[] = [
    { icon: 'check', text: `Same rules as ${other.name}` },
    { icon: 'undo', text: 'Checks and rollback' },
    { icon: 'server', text: charts ? 'Images, charts and system packages' : 'Images and system packages' },
  ];
  const card = (on: boolean, mark: React.ReactNode, name: string, points: React.ReactNode, pick?: () => void) => (
    <button type="button" role="radio" aria-checked={on} className="keeper" disabled={busy} onClick={pick}>
      <Light on={on} look={look} />
      <span className="keeper-body">
        <span className="keeper-head">
          {mark}
          <span className="text">
            <b>{name}</b>
            <span>{on ? 'Active' : 'Inactive'}</span>
          </span>
        </span>
        {points}
      </span>
    </button>
  );
  return (
    <div className="keepers" role="radiogroup" aria-label="Update service">
      {card(
        !site,
        <AppMark name={other.logo} label={other.name} size={46} />,
        other.name,
        <Points list={other.facts.slice(0, 3)} />,
      )}
      {card(site, <Chip icon="update" size={46} />, 'Built-in updates', <Points list={own} />, onPick)}
    </div>
  );
}

const doneBy = (step: string) => step.replace(/^\w+/, (verb) => `${verb.toLowerCase()}s`);
export function TakeOver({ id }: { id: string }) {
  const { data, state, fault } = useCall('updates.others', {});
  const may = useMay('updates');
  const work = useWork(`take ${id}`, () => run('updates.take', { from: id }));
  const other = data?.find((one) => one.id === id);
  if (!other)
    return <p className="none">{state === 'loading' ? 'Loading…' : (fault ?? 'Another update service is active')}</p>;
  const rest = data!.filter((one) => one.id !== id && !one.active);
  const busy = work.phase === 'asking' || work.phase === 'busy' || work.phase === 'approval';
  const take = () => !busy && may && work.run();
  return (
    <div className="take">
      <h3>{busy ? 'Switching to built-in updates' : `${other.name} is active`}</h3>
      <p>
        Only one service can manage updates.{other.steps.length > 0 && ` Switching ${listed(other.steps.map(doneBy))}.`}
      </p>
      <Services other={other} site={busy} busy={busy} onPick={take} />
      {rest.length > 0 && (
        <div className="bots">
          <span className="bot-row">
            {rest.map((one) => (
              <Tooltip key={one.id} content={one.name}>
                <span role="img" aria-label={one.name}>
                  <AppMark name={one.logo} label={one.name} size={32} />
                </span>
              </Tooltip>
            ))}
          </span>
          <span>{rest.length} other update services checked, none active</span>
        </div>
      )}
      <div className="take-foot">
        {may ? (
          <button
            type="button"
            className="act main"
            data-state={busy ? 'busy' : undefined}
            aria-disabled={busy}
            onClick={take}
          >
            {busy && <Working />}
            <span className="take-word">
              {busy ? (work.text ?? 'Starting…') : work.phase === 'failed' ? 'Retry' : 'Switch to built-in updates'}
            </span>
          </button>
        ) : (
          <span className="up-takes left">
            <Icon name="lock" size={16} /> No permission to switch
          </span>
        )}
        {work.phase === 'failed' && (
          <p className="stop" role="alert">
            {work.fault}
          </p>
        )}
        <button type="button" className="take-keep" disabled={busy} onClick={closeView}>
          Keep {other.name}
        </button>
      </div>
    </div>
  );
}
