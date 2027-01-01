import type { PowerPart } from '@labstead/sdk';
import { useState } from 'react';
import { Dither } from '../../dither/charts';
import { hex, mix, type Paint, pass8, type Rgb, WHITE } from '../../dither/engine';
import { useFormat } from '../../format';
import { useTint } from '../../state/look';
import { Name } from '../../ui/name';
import type { FaceProps } from '../kit';
import { Empty, Face } from '../parts';
import { usePower } from './use-power';

const tones: Record<Exclude<PowerPart['group'], 'machine'>, string> = {
  storage: '#8d7ce0',
  network: '#d9704a',
  other: '#7c838b',
};
const order: PowerPart['group'][] = ['machine', 'storage', 'network', 'other'];
const LEAVES = 7;
const GAP = 0.03;
const GROUP_GAP = 0.045;
const LINE = 0.098;

interface Leaf {
  key: string;
  name: string;
  power: number;
  group: PowerPart['group'];
  tone: string;
}
function leavesOf(parts: readonly PowerPart[], tint: string): Leaf[] {
  const toneOf = (group: PowerPart['group']) => (group === 'machine' ? tint : tones[group]);
  const many = parts.length > LEAVES;
  const own = many ? parts.slice(0, LEAVES - 1) : parts;
  const rest = Map.groupBy(many ? parts.slice(LEAVES - 1) : [], ({ group }) => group);
  const leaves = own.map(
    ({ kind, id, name, power, group }): Leaf => ({ key: `${kind} ${id}`, name, power, group, tone: toneOf(group) }),
  );
  for (const [group, list] of rest)
    leaves.push({
      key: `more ${group}`,
      name: list.length === 1 ? list[0]!.name : `${list.length} more`,
      power: list.reduce((sum, { power }) => sum + power, 0),
      group,
      tone: toneOf(group),
    });
  return leaves
    .filter(({ power }) => power > 0)
    .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || b.power - a.power);
}
function spaced(centres: number[]) {
  const out = [...centres];
  for (let i = 1; i < out.length; i++) out[i] = Math.max(out[i]!, out[i - 1]! + LINE);
  const last = out.length - 1;
  if (last >= 0) out[last] = Math.min(out[last]!, 1 - LINE / 2);
  for (let i = last - 1; i >= 0; i--) out[i] = Math.min(out[i]!, out[i + 1]! - LINE);
  return out;
}

export default function Energy(_: FaceProps) {
  const format = useFormat();
  const tint = useTint();
  const [over, setOver] = useState<string | null>(null);
  const { watts, parts, state } = usePower();
  const leaves = leavesOf(parts, tint);
  if (watts === undefined || !leaves.length)
    return (
      <Face icon="power" title="Power distribution">
        {state !== 'loading' && <Empty>No power data</Empty>}
      </Face>
    );
  const groups = order.flatMap((id) => {
    const kids = leaves.filter(({ group }) => group === id);
    return kids.length ? [{ id, kids, tone: kids[0]!.tone }] : [];
  });
  const sum = leaves.reduce((total, { power }) => total + power, 0);
  const scale = 1 - GAP * (leaves.length - 1);
  const tops: number[] = [];
  let y = 0;
  for (const leaf of leaves) {
    tops.push(y);
    y += (leaf.power / sum) * scale + GAP;
  }
  const names = spaced(leaves.map((leaf, i) => tops[i]! + ((leaf.power / sum) * scale) / 2));
  const paint: Paint = (frame, tick) => {
    const { width, height } = frame;
    const middle = width * 0.36;
    const start = (1 - scale) / 2;
    let groupY = (1 - scale - GROUP_GAP * (groups.length - 1)) / 2;
    let sourceY = start;
    let index = 0;
    const ribbon = (
      x0: number,
      x1: number,
      [a0, a1]: [number, number],
      [b0, b1]: [number, number],
      ink: Rgb,
      dim: number,
    ) => {
      const light = mix(ink, WHITE, 0.6);
      for (let x = Math.floor(x0); x < x1; x++) {
        const t = (x - x0) / (x1 - x0);
        const e = t * t * (3 - 2 * t);
        const first = Math.round((a0 + (b0 - a0) * e) * height);
        const last = Math.max(first + 1, Math.round((a1 + (b1 - a1) * e) * height));
        const wave = 0.5 + 0.5 * Math.sin((x - tick * 1.1) * 0.16 + a0 * 9);
        for (let row = first; row < last; row++) {
          const edge = row === first || row === last - 1;
          if (pass8((x - Math.floor(tick * 1.1)) & 1023, row, edge ? 0.62 : 0.2 + 0.34 * wave))
            frame.dot(x, row, edge ? light : ink, (edge ? 0.7 : 0.8) * dim);
        }
      }
    };
    const post = (x: number, step: number, from: number, to: number, ink: Rgb, dim: number) => {
      const first = Math.round(from * height);
      for (let row = first; row < Math.max(first + 1, Math.round(to * height)); row++)
        for (let i = 0; i < 3; i++) frame.dot(x + i * step, row, ink, dim);
    };
    for (const { kids, tone } of groups) {
      const ink = hex(tone);
      const share = (kids.reduce((total, { power }) => total + power, 0) / sum) * scale;
      const lit = over === null || kids.some(({ key }) => key === over);
      ribbon(3, middle - 1, [sourceY, sourceY + share], [groupY, groupY + share], ink, lit ? 1 : 0.25);
      let from = groupY;
      for (const kid of kids) {
        const part = (kid.power / sum) * scale;
        ribbon(
          middle + 3,
          width - 3,
          [from, from + part],
          [tops[index]!, tops[index]! + part],
          ink,
          over === null || over === kid.key ? 1 : 0.2,
        );
        post(
          width - 1,
          -1,
          tops[index]!,
          tops[index]! + part,
          mix(ink, WHITE, 0.75),
          over === null || over === kid.key ? 1 : 0.3,
        );
        from += part;
        index++;
      }
      post(Math.floor(middle), 1, groupY, groupY + share, mix(ink, WHITE, 0.75), lit ? 1 : 0.25);
      sourceY += share;
      groupY += share + GROUP_GAP;
    }
    post(0, 1, start, start + scale, WHITE, 0.92);
  };
  const [value, unit] = format.parts.power(watts);
  return (
    <Face icon="power" title="Power distribution" aside={`${format.cost((watts / 1000) * 24)} per day`}>
      <div className="energy">
        <div className="energy-now">
          <p className="big tab">
            {unit === 'W' ? Math.round(watts) : value}
            <small>{unit}</small>
          </p>
        </div>
        <div className="energy-plot">
          <Dither paint={paint} live className="fill" />
        </div>
        <ul className="energy-names tab" onPointerLeave={() => setOver(null)}>
          {leaves.map((leaf, i) => (
            <li key={leaf.key} style={{ top: `${names[i]! * 100}%` }} onPointerEnter={() => setOver(leaf.key)}>
              <span className="cut">
                <Name>{leaf.name}</Name>
              </span>
              <b>{leaf.power < 9.95 ? +leaf.power.toFixed(1) : Math.round(leaf.power)}</b>
            </li>
          ))}
        </ul>
      </div>
    </Face>
  );
}
