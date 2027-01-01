export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export function squarify<T extends { gb: number }>(items: T[], { x, y, w, h }: Rect): (T & Rect)[] {
  if (!items.length || w <= 0 || h <= 0) return [];
  const all = items.reduce((n, i) => n + i.gb, 0);
  const across = w >= h;
  const side = across ? h : w;
  let taken: T[] = [];
  let worst = Infinity;
  for (let i = 1; i <= items.length; i++) {
    const row = items.slice(0, i);
    const sum = row.reduce((n, r) => n + r.gb, 0);
    const thick = ((sum / all) * w * h) / side;
    const ratio = Math.max(...row.map((r) => Math.max(thick / ((r.gb / sum) * side), ((r.gb / sum) * side) / thick)));
    if (ratio > worst) break;
    worst = ratio;
    taken = row;
  }
  const sum = taken.reduce((n, r) => n + r.gb, 0);
  const thick = ((sum / all) * w * h) / side;
  let at = 0;
  const placed = taken.map((r) => {
    const long = (r.gb / sum) * side;
    const block = across ? { ...r, x, y: y + at, w: thick, h: long } : { ...r, x: x + at, y, w: long, h: thick };
    at += long;
    return block;
  });
  const rest = items.slice(taken.length);
  return [
    ...placed,
    ...squarify(rest, across ? { x: x + thick, y, w: w - thick, h } : { x, y: y + thick, w, h: h - thick }),
  ];
}
export const snap = ({ x, y, w, h }: Rect, gap: number): Rect => {
  const left = Math.round(x);
  const top = Math.round(y);
  return {
    x: left,
    y: top,
    w: Math.max(1, Math.round(x + w) - left - gap),
    h: Math.max(1, Math.round(y + h) - top - gap),
  };
};
