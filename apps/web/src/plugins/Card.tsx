import type { PluginEntry } from '@labstead/protocol';
import { type CSSProperties, useMemo } from 'react';
import { hex, ramp } from '../dither/engine';
import type { Lit } from '../dither/flip';
import { useTint } from '../state/look';
import { Chip } from '../ui/act';
import { Icon, isIcon } from '../ui/icon';
import { Light } from '../ui/light';
import { AppMark } from '../ui/logo';

type Marked = Pick<PluginEntry, 'name' | 'logo' | 'icon'>;
export const PluginMark = ({ plugin, size, from }: { plugin: Marked; size: number; from?: string }) =>
  plugin.logo || !isIcon(plugin.icon) ? (
    <AppMark name={plugin.logo} label={plugin.name} size={size} from={from} />
  ) : (
    <Chip icon={plugin.icon} size={size} from={from} />
  );

const behindLogo: Lit['at'] = (u, v) => 0.6 * Math.max(0, 1 - Math.hypot((u - 0.23) * 1.05, (v - 0.21) * 1.15) / 0.78);
const lights = new Map<string, Lit>();
export function useLogoLight() {
  const tint = useTint();
  return useMemo(() => {
    const light = lights.get(tint) ?? { tones: ramp(hex(tint)), at: behindLogo, kept: new Map() };
    lights.set(tint, light);
    return light;
  }, [tint]);
}
const nth = (index: number) => ({ '--i': index }) as CSSProperties;

export function Pick({
  plugin,
  on,
  onPick,
  index,
  broad,
}: {
  plugin: PluginEntry;
  on: boolean;
  onPick: () => void;
  index: number;
  broad?: boolean;
}) {
  const look = useLogoLight();
  return (
    <button
      type="button"
      className={`plug${broad ? ' broad' : ''}`}
      aria-pressed={on}
      aria-label={`${plugin.name}. ${broad ? plugin.about : plugin.what}`}
      onClick={onPick}
      style={nth(index)}
    >
      <Light on={on} look={look} />
      <span className="plug-body">
        <PluginMark plugin={plugin} size={42} />
        <Icon name={on ? 'check' : 'plus'} size={17} weight={2} className="plug-state" />
        <b className="cut">{plugin.name}</b>
        <span className="plug-what">{broad ? plugin.about : plugin.what}</span>
      </span>
    </button>
  );
}

export function PluginCard({
  plugin,
  on,
  onAdd,
  onOpen,
  note,
  index,
}: {
  plugin: PluginEntry;
  on: boolean;
  onAdd: () => void;
  onOpen: () => void;
  note?: string;
  index: number;
}) {
  const look = useLogoLight();
  return (
    <li className={`plug${on ? ' on' : ''}`} style={nth(index)}>
      <Light on={on} look={look} />
      <button type="button" className="plug-hit" aria-label={`Open ${plugin.name}`} onClick={onOpen} />
      <span className="plug-body">
        <PluginMark plugin={plugin} size={42} />
        <b className="cut">{plugin.name}</b>
        <span className={`plug-what${note ? ' warn-text' : ''}`}>{note ?? plugin.what}</span>
      </span>
      {!on && (
        <button type="button" className="act plug-add" aria-label={`Enable ${plugin.name}`} onClick={onAdd}>
          Enable
        </button>
      )}
    </li>
  );
}
