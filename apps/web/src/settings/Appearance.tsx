import type { Settings } from '@labstead/protocol';
import { tints } from '../board/panels';
import { Backdrop } from '../board/Thumb';
import { Tooltip } from '../components/arc/tooltip/tooltip';
import { useSettings } from '../live/hooks';
import { Card, Words } from '../ui/card';
import { Icon } from '../ui/icon';
import { Glow } from '../ui/shining';
import { Big, Under } from '../widgets/parts';
import { save, useTyped } from './save';

type Look = Settings['look'];
const sizes = [90, 100, 110, 125] as const;
const corners = ['round', 'small', 'none'] as const;
const cornerName = { round: 'Round', small: 'Small', none: 'Off' };
const grounds = [
  ['glow', 'Glow', 0.94],
  ['soft', 'Soft', 0.42],
  ['plain', 'Off', 0],
] as const;
const switched: [number, string][] = [
  [1, 'On'],
  [0, 'Off'],
];
const put = (look: Partial<Look>) => void save({ look });

export function Appearance() {
  const { look } = useSettings();
  const own = useTyped(look.accent, (accent) => accent !== look.accent && put({ accent }));
  const tint = own.text;
  const known = tints.find(([value]) => value === tint);
  return (
    <div className="set-board look-board">
      <Card icon="paint" title="Accent color" area="wide" aside={known?.[1] ?? tint}>
        <div className="tint-picks" role="group" aria-label="Accent color">
          {tints.map(([value, name]) => (
            <Tooltip key={value} content={name}>
              <button
                type="button"
                aria-label={name}
                aria-pressed={tint === value}
                onClick={() => put({ accent: value })}
              >
                <Glow tone={value} strength={0.95} />
              </button>
            </Tooltip>
          ))}
          <Tooltip content="Custom color">
            <label className="tint-own" aria-label="Custom color" data-on={!known || undefined}>
              {!known && <Glow tone={tint} strength={0.95} />}
              <input type="color" value={tint} onChange={(event) => own.type(event.target.value)} />
              <Icon name="plus" size={16} weight={2} />
            </label>
          </Tooltip>
        </div>
      </Card>
      <Card icon="sun" title="Background" area="wide" aside={grounds.find(([value]) => value === look.ground)![1]}>
        <div className="ground-picks">
          {grounds.map(([value, name, peak]) => (
            <Backdrop
              key={value}
              tone={tint}
              peak={peak}
              label={name}
              on={look.ground === value}
              onPick={() => put({ ground: value })}
            />
          ))}
        </div>
      </Card>
      <Card icon="search" title="Size">
        <Big value={look.size} unit="%" />
        <Words
          label="Size"
          options={sizes.map((size) => [size, String(size)])}
          value={look.size}
          onPick={(size) => put({ size: size as Look['size'] })}
        />
      </Card>
      <Card icon="arrange" title="Corners">
        <Big value={cornerName[look.corners]} size={30} />
        <Words
          label="Corners"
          options={corners.map((id, i) => [i, cornerName[id]])}
          value={corners.indexOf(look.corners)}
          onPick={(i) => put({ corners: corners[i]! })}
        />
      </Card>
      <Card icon="fan" title="Motion">
        <Big value={look.motion ? 'On' : 'Off'} />
        <Words
          label="Motion"
          options={switched}
          value={look.motion ? 1 : 0}
          onPick={(on) => put({ motion: Boolean(on) })}
        />
      </Card>
      <Card icon="activity" title="Health light">
        <Big value={look.health ? 'On' : 'Off'} />
        <Under>{look.health ? 'Amber or red' : 'Accent color'}</Under>
        <Words
          label="Health light"
          options={switched}
          value={look.health ? 1 : 0}
          onPick={(on) => put({ health: Boolean(on) })}
        />
      </Card>
    </div>
  );
}
