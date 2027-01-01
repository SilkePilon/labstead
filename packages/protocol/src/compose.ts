import type { Placed, Size, Wishes } from './boards.ts';

export type SizesOf = (widget: Placed) => readonly Size[] | undefined;
type Unit = Placed[];
const MOST_LARGE = 3;
const FULL = 3;
const BEFORE = 4;
const NARROW = 4;
const MOST_PAIRED = 2;
const SHARED = { cols: 8, rows: 3 };

interface Shape {
  height: number;
  bands: number;
  used: number;
}
function* shapes(half: number, rows: number, large: number): Generator<Shape> {
  const most = Math.max(1, Math.min(MOST_LARGE, (half + 1) >> 1));
  const crowded = Math.max(1, half - 1);
  for (let height = rows; height > 0; height--) {
    const calm = Math.min(height >> 1, Math.max(1, (height - 1) >> 1));
    const order = [...Array.from({ length: calm + 1 }, (_, i) => calm - i), calm + 1];
    for (const [each, all] of [
      [most, order.filter((count) => count <= height >> 1)],
      [crowded, [calm]],
    ] as const)
      for (const bands of all)
        for (let used = Math.min(large, bands * each); used >= bands; used--) yield { height, bands, used };
  }
}

export interface Layout {
  cols: number;
  widgets: Placed[];
}
export function layoutOf({ first, large, more }: Wishes, width: number, tall: number, sizesOf?: SizesOf): Layout {
  const { cols, rows } = width < SHARED.cols ? SHARED : { cols: width, rows: tall };
  const mayBeWide = (widget: Placed) => sizesOf?.(widget)?.includes('2x1') === true;
  const wide = (widget: Placed): Placed => ({ ...widget, size: '2x1' });
  const isPair = (unit: Unit) => unit.length === 2 && unit.every(mayBeWide);

  const unitsOf = (list: readonly Placed[]) => {
    const units: Unit[] = [];
    let open: Unit | undefined;
    for (const widget of list) {
      if (widget.size !== '1x1') units.push([widget]);
      else if (open) {
        open.push(widget);
        open = undefined;
      } else units.push((open = [widget]));
    }
    return units.flatMap((unit) => (unit !== open ? [unit] : mayBeWide(unit[0]!) ? [unit.map(wide)] : []));
  };
  const widen = (units: Unit[], missing: number) => {
    const chosen = new Set(units.filter(isPair).slice(0, Math.max(0, missing)));
    return units.flatMap((unit) => (chosen.has(unit) ? unit.map((one) => [wide(one)]) : [unit]));
  };

  const narrow = (units: Unit[], over: number) => {
    const small = units.filter((unit) => unit.length === 1 && sizesOf?.(unit[0]!)?.includes('1x1')).slice(-over * 2);
    if (small.length < over * 2) return undefined;
    const pairs = small.flatMap((unit, i) =>
      i % 2 ? [] : [[unit, small[i + 1]!].map(([widget]): Placed => ({ ...widget!, size: '1x1' }))],
    );
    const at = new Map(small.map((unit, i) => [unit, i]));
    return units.flatMap((unit) => {
      const place = at.get(unit);
      return place === undefined ? [unit] : place % 2 ? [] : [pairs[place / 2]!];
    });
  };

  function fill(half: number, least: number, whole: boolean): Placed[] | undefined {
    for (const { height, bands, used } of shapes(half, rows, large.length)) {
      if (height < least) return undefined;
      const need = half * height - used * 2;
      const spare = large.slice(used).filter(mayBeWide).map(wide);
      const units = unitsOf([...first, ...more.slice(0, BEFORE), ...spare, ...more.slice(BEFORE)]);
      const over = units.length - need;
      if (-over > units.filter(isPair).length || (whole && over > MOST_PAIRED)) continue;
      const left = whole && over > 0 ? narrow(units, over) : widen(units, -over).slice(0, need);
      if (!left) continue;
      const big = large.slice(0, used);
      const take = (count: number) => left.splice(0, count).flat();
      const top = height > bands * 2 ? take(half) : [];
      const body = Array.from({ length: bands }, (_, band) => {
        const here = Math.floor((used + bands - 1 - band) / bands);
        return [...big.splice(0, here), ...take((half - here) * 2)];
      });
      return [...top, ...body.flat(), ...take(need)];
    }
    return undefined;
  }

  const shown = (own: number, widgets: Placed[]): Layout => ({ cols: width < SHARED.cols ? width : own, widgets });
  const full = fill(cols >> 1, FULL, false);
  if (full) return shown(cols, full);
  for (const least of [2, 1])
    for (let own = cols; own >= NARROW; own -= 2) {
      const small = fill(own >> 1, least, true);
      if (small) return shown(own, small);
    }
  return shown(cols, [...large, ...first, ...more]);
}
export const compose = (...wanted: Parameters<typeof layoutOf>) => layoutOf(...wanted).widgets;
