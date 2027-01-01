import { useCallback } from 'react';
import type { Rgb } from '../dither/engine';
import { hex } from '../dither/engine';
import { useItem, useItems } from '../live/hooks';
import { useTint } from '../state/look';
import type { View } from '../state/ui';
import { Chip } from '../ui/act';
import { Icon } from '../ui/icon';
import { Switch } from '../ui/light';
import { colorOf, hueOf, rgbOf } from '../widgets/home/hue';
import { SceneButton } from '../widgets/home/scene-button';
import { Strip } from '../widgets/home/strip';
import { changeLamp, iconOfLamp, type Lamp, useLampNow, whiteAt } from '../widgets/home/use-lamp';
import { Frame } from './Sheet';

const COLDEST = 6500;
const WARMEST = 2200;
const kelvinAt = (u: number) => Math.round((WARMEST + u * (COLDEST - WARMEST)) / 50) * 50;
const partOf = (kelvin: number) => Math.max(0, Math.min(1, (kelvin - WARMEST) / (COLDEST - WARMEST)));
const whites = (u: number): Rgb => whiteAt(kelvinAt(u));

function Found({ lamp }: { lamp: Lamp }) {
  const tint = useTint();
  const { level, dims, color, temperature, may, fault } = useLampNow(lamp);
  const { id, modes = [] } = lamp;
  const offline = lamp.state === 'offline';
  const all = useItems('scene');
  const scenes = all.items.filter(({ room }) => room !== undefined && room === lamp.room);
  const tone = color ? hex(color) : lamp.type === 'plug' ? hex(tint) : whiteAt(temperature ?? 2700);
  const toneAt = useCallback(() => tone, [tone.join()]);
  const word = offline ? 'Offline' : level ? (dims ? `${level}%` : 'On') : 'Off';
  return (
    <Frame
      loading={all.state === 'loading'}
      lead={<Chip icon={iconOfLamp(lamp)} size={42} />}
      title={lamp.name}
      note={fault ? <span className="bad">{fault}</span> : [lamp.room, word].filter(Boolean).join(', ')}
      actions={
        <Switch
          checked={level > 0}
          disabled={!may}
          onCheckedChange={(on) => changeLamp(id, { on })}
          aria-label={lamp.name}
        />
      }
    >
      <div className="strips">
        {dims && (
          <Strip
            label="Brightness"
            word={word}
            value={level / 100}
            toneAt={toneAt}
            fills
            disabled={!may}
            onChange={(u, moving) => {
              const next = Math.round(u * 100);
              changeLamp(id, next ? { on: true, level: next } : { on: false }, moving);
            }}
          />
        )}
        {modes.includes('temperature') && (
          <Strip
            label="Color temperature"
            word={temperature === undefined ? '–' : `${Math.round(temperature).toLocaleString('en-US')} K`}
            value={temperature === undefined ? undefined : partOf(temperature)}
            toneAt={whites}
            disabled={!may}
            onChange={(u, moving) => changeLamp(id, { on: true, temperature: kelvinAt(u) }, moving)}
          />
        )}
        {modes.includes('color') && (
          <Strip
            label="Color"
            word={color ? color.toUpperCase() : 'White'}
            value={color ? hueOf(color) : undefined}
            toneAt={rgbOf}
            disabled={!may}
            onChange={(u, moving) => changeLamp(id, { on: true, color: colorOf(Math.min(0.999, u)) }, moving)}
          />
        )}
      </div>
      {!dims && !modes.length && <p className="none">No brightness or color</p>}
      {scenes.length > 0 && (
        <>
          <h3 className="sub">Scenes</h3>
          <ul className="actions open">
            {scenes.map((scene) => (
              <li key={scene.id}>
                <SceneButton scene={scene} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Frame>
  );
}
export default function LightView({ id }: View) {
  const { item, state } = useItem('light', id);
  if (item) return <Found lamp={item} />;
  return (
    <Frame loading={state === 'loading'} lead={<Icon name="bulb" size={18} />} title="Light">
      <p className="none">{state === 'loading' ? 'Loading…' : 'Light not found'}</p>
    </Frame>
  );
}
