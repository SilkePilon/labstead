import { useState } from 'react';
import { useChannels } from '../alerts/channels';
import { usePush } from '../alerts/push';
import { run } from '../live/call';
import { useMay, useSettings } from '../live/hooks';
import { pushView } from '../state/ui';
import { Act } from '../ui/act';
import { Icon, isIcon } from '../ui/icon';
import { Light, Switch, useGlow } from '../ui/light';
import { Logo } from '../ui/logo';
import { save } from './save';

const rising = (_: number, v: number) => 0.12 + 0.5 * v;

function Browser() {
  const { on, busy, why, fault, turn } = usePush();
  return (
    <label className="watch-switch" data-off={why ? '' : undefined}>
      <span className="text">
        <b>Push on this device</b>
        <span className={fault ? 'bad' : undefined}>
          {fault || why || (busy ? 'Waiting for the browser…' : on ? 'Notifications are on' : 'Notifications are off')}
        </span>
      </span>
      <Switch
        checked={on}
        disabled={Boolean(why) || busy}
        onCheckedChange={(next) => void turn(next)}
        aria-label="Push on this device"
      />
    </label>
  );
}

export function Channels() {
  const { channels: chosen } = useSettings().alerts;
  const { shown, active } = useChannels(chosen);
  const may = useMay('plugins');
  const look = useGlow(rising);
  const [fault, setFault] = useState('');
  const test = async () => {
    setFault('');
    const answers = await Promise.all(
      active.map(async ({ id, name }) => ({ name, ...(await run('alerts.test', { channel: id })) })),
    );
    const failed = answers.filter(({ ok }) => !ok);
    if (!failed.length) return;
    const text = failed.map(({ name, fault: why }) => `${name}: ${why ?? 'Not sent'}`).join('. ');
    setFault(text);
    throw new Error(text);
  };
  return (
    <section className="watch-now watch-send">
      <h4>Send to</h4>
      <ul className="channels">
        {shown.map(({ id, name, plugin, ready }) => {
          const on = ready && chosen.includes(id);
          const pick = () => {
            if (!ready) return pushView({ name: 'plugin', id: plugin!.id, tab: 'set' });
            void save({ alerts: { channels: on ? chosen.filter((one) => one !== id) : [...chosen, id] } });
          };
          return (
            <li key={id}>
              <button
                type="button"
                className="app-card"
                aria-label={name}
                aria-pressed={on}
                disabled={!ready && !may}
                onClick={pick}
              >
                <Light on={on} look={look} />
                {plugin?.logo ? (
                  <Logo name={plugin.logo} label={name} size={22} />
                ) : (
                  <Icon name={!plugin ? 'bell' : isIcon(plugin.icon) ? plugin.icon : 'send'} size={20} />
                )}
              </button>
              <span className="cut">{name}</span>
            </li>
          );
        })}
        {may && (
          <li>
            <button
              type="button"
              className="app-card"
              aria-label="More channels"
              onClick={() => pushView({ name: 'plugins', tab: 'more' })}
            >
              <Icon name="plus" size={18} />
            </button>
            <span className="cut">More</span>
          </li>
        )}
      </ul>
      {chosen.includes('push') && <Browser />}
      {may && active.length > 0 && (
        <div className="watch-test">
          <span className={fault ? 'bad' : undefined} role="status">
            {fault}
          </span>
          <Act id="alerts-test" label="Send test message" done="Sent" start={test} />
        </div>
      )}
    </section>
  );
}
