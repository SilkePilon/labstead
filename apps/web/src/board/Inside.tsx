import type { PluginEntry } from '@labstead/protocol';
import { Suspense } from 'react';
import { useMay } from '../live/hooks';
import { kindOf } from '../live/kinds';
import type { Placed } from '../state/boards';
import { openView, useUi } from '../state/ui';
import { Go } from '../ui/act';
import { Boundary } from '../ui/boundary';
import { isIcon } from '../ui/icon';
import { Logo } from '../ui/logo';
import type { Widget } from '../widgets/kit';
import { type Standing, useStanding } from '../widgets/offer';
import { Big, Empty, Face, FootAct, Loading, Own, Under } from '../widgets/parts';
import { widgetOf } from '../widgets/registry';

function Waits({
  widget,
  kind,
  standing,
}: {
  widget: Placed;
  kind: Widget;
  standing: Extract<Standing, { state: 'waiting' | 'failed' }>;
}) {
  const small = widget.size === '1x1';
  const { plugin, state, fault } = standing;
  const failed = state === 'failed';
  const secret = Object.values(plugin.connect?.fields ?? {}).some((field) => field.type === 'secret');
  return (
    <Face
      icon={
        plugin.logo ? (
          <Logo name={plugin.logo} label={plugin.name} size={18} />
        ) : isIcon(plugin.icon) ? (
          plugin.icon
        ) : (
          kind.icon
        )
      }
      title={kind.name}
      className="app-face waits"
    >
      <Big value={failed ? 'No connection' : 'Not connected'} size={small ? 17 : undefined} />
      <Under>
        {small
          ? plugin.name
          : failed
            ? (fault ?? `${plugin.name} does not answer`)
            : `${secret || plugin.connect?.signIn ? 'Credentials' : 'Address'} for ${plugin.name} required`}
      </Under>
      <FootAct>
        <Go
          label={failed ? 'Review' : 'Connect'}
          run={() => openView({ name: 'plugin', id: plugin.id, tab: 'set' }, widget.id)}
        />
      </FootAct>
    </Face>
  );
}

function TurnOn({ widget, kind, plugin }: { widget: Placed; kind: Widget; plugin: PluginEntry }) {
  const small = widget.size === '1x1';
  const may = useMay('plugins');
  const name = `${kindOf(kind.reads[0]!)?.name ?? kind.name} readings`;
  return (
    <Face icon={kind.icon} title={kind.name} className="app-face waits">
      <Big value="Off" size={small ? 17 : undefined} />
      <Under>{small ? name : `${name} are off`}</Under>
      {may && (
        <FootAct>
          <Go
            label={small ? 'Turn on' : `Turn on ${name.toLowerCase()}`}
            run={() => openView({ name: 'plugin', id: plugin.id }, widget.id)}
          />
        </FootAct>
      )}
    </Face>
  );
}

export function Inside({ widget }: { widget: Placed }) {
  const kind = widgetOf(widget.kind, widget.source);
  const standing = useStanding(kind);
  useUi((now) => now.cols);
  if (!kind)
    return (
      <Face icon="puzzle" title="Widget">
        <Empty>Not available</Empty>
      </Face>
    );
  if (standing.state === 'off') return <TurnOn widget={widget} kind={kind} plugin={standing.plugin} />;
  if (standing.state !== 'ready') return <Waits widget={widget} kind={kind} standing={standing} />;
  return (
    <Own.Provider value={widget}>
      <Boundary
        name={kind.name}
        failed={(again) => (
          <Face icon={kind.icon} title={kind.name} className="waits">
            <Big value="Not available" size={widget.size === '1x1' ? 17 : undefined} />
            <Under>Widget error</Under>
            <FootAct>
              <Go label="Retry" run={again} />
            </FootAct>
          </Face>
        )}
      >
        <Suspense fallback={<Loading icon={kind.icon} title={kind.name} />}>
          <kind.Face id={widget.id} size={widget.size} style={widget.style} source={widget.source} kind={widget.kind} />
        </Suspense>
      </Boundary>
    </Own.Provider>
  );
}
