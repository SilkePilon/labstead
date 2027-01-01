import { badgeShape, type Known, marksOf } from '@labstead/protocol/marks';
import { type CSSProperties, useState } from 'react';
import { type Trouble, TroubleDither } from '../dither/trouble';
import { at } from '../live/base';
import { Icon, type IconName } from './icon';
import { isFound, type Look, lookOf } from './look';

const missing = new Set<string>();
const urlOf = (name: string) => (/^(https?:|data:|\/)/.test(name) ? name : at(`/logos/${encodeURIComponent(name)}`));
function useLogo(name: string | null | undefined) {
  const [, redraw] = useState(0);
  const url = name && !missing.has(name) ? urlOf(name) : undefined;
  const failed = () => {
    missing.add(name!);
    redraw((n) => n + 1);
  };
  return { url, failed };
}
const looks = new Map<string, Look>();

function Picture({
  name,
  url,
  failed,
  size,
  className,
  style,
}: {
  name: string | null | undefined;
  url: string;
  failed: () => void;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const [, redraw] = useState(0);
  const look = isFound(name) ? (looks.get(name!) ?? 'new') : undefined;
  return (
    <img
      className={className}
      src={url}
      width={size}
      height={size}
      alt=""
      draggable={false}
      style={style}
      data-look={look}
      onLoad={
        look === 'new'
          ? ({ currentTarget }) => {
              looks.set(name!, lookOf(currentTarget));
              redraw((n) => n + 1);
            }
          : undefined
      }
      onError={failed}
    />
  );
}
const letterOf = (label: string) => label.trim().slice(0, 1).toUpperCase() || '?';

export function Logo({
  name,
  label,
  size = 28,
  style,
}: {
  name: string | null | undefined;
  label?: string;
  size?: number;
  style?: CSSProperties;
}) {
  const { url, failed } = useLogo(name);
  if (url) return <Picture className="logo" name={name} url={url} failed={failed} size={size} style={style} />;
  return (
    <span className="logo letter" style={{ width: size, height: size, fontSize: size * 0.42, ...style }} aria-hidden>
      {letterOf(label ?? name ?? '')}
    </span>
  );
}

export function AppFace({ name, label, state }: { name: string | null | undefined; label: string; state?: Trouble }) {
  const { url, failed } = useLogo(name);
  return (
    <>
      <TroubleDither state={state} />
      {url ? <Picture name={name} url={url} failed={failed} /> : <b aria-hidden>{letterOf(label)}</b>}
    </>
  );
}

export function AppMark({
  name,
  label,
  size = 36,
  from,
  state,
}: {
  name: string | null | undefined;
  label: string;
  size?: number;
  from?: string;
  state?: Trouble;
}) {
  return (
    <span className="app-card" data-from={from} style={{ width: size, fontSize: size * 0.42 }}>
      <AppFace name={name} label={label} state={state} />
    </span>
  );
}

const shapes: Record<string, IconName> = {
  nas: 'drive',
  router: 'router',
  switch: 'network',
  accessPoint: 'router',
  laptop: 'laptop',
  desktop: 'screen',
  board: 'cpu',
  virtual: 'layers',
  container: 'box',
};
interface Machine extends Known {
  shape?: string;
}
const BADGED = 34;
export function Badge({ name, size }: { name: string | undefined; size: number }) {
  const { url, failed } = useLogo(size >= BADGED ? name : undefined);
  return url ? (
    <span className="badge" data-shape={badgeShape(name)}>
      <Picture name={name} url={url} failed={failed} />
    </span>
  ) : null;
}
const iconOfMachine = ({ shape, type }: Machine): IconName => shapes[shape ?? ''] ?? shapes[type ?? ''] ?? 'server';
export function MachineLogo({ machine, size = 17 }: { machine: Machine; size?: number }) {
  const { main } = marksOf(machine);
  const { url, failed } = useLogo(main);
  return url ? (
    <Picture className="logo" name={main} url={url} failed={failed} size={size} />
  ) : (
    <Icon name={iconOfMachine(machine)} size={size} />
  );
}
export function MachineMark({
  machine,
  size = 36,
  from,
  state,
}: {
  machine: Machine;
  size?: number;
  from?: string;
  state?: Trouble;
}) {
  const { main, badge } = marksOf(machine);
  const { url, failed } = useLogo(main);
  return (
    <span className="app-card" data-from={from} style={{ width: size }}>
      <TroubleDither state={state} />
      {url ? (
        <Picture name={main} url={url} failed={failed} />
      ) : (
        <Icon name={iconOfMachine(machine)} size={Math.round(size * 0.52)} />
      )}
      <Badge name={badge} size={size} />
    </span>
  );
}
