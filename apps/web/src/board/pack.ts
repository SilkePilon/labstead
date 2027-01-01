import { type Placed, type Size, spanOf } from '../state/boards';

export const GAP = 10;
export const ROW = 164;
export interface Slot {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function fit(size: Size, cols: number): [number, number] {
  const [w, h] = spanOf(size);
  if (cols >= 6) return [w, h];
  if (cols === 4) return [w === 3 ? 2 : Math.min(4, w), h];
  return [w === 1 ? 1 : 2, h];
}

export function pack(widgets: Placed[], cols: number) {
  const taken = new Set<string>();
  const slots = new Map<string, Slot>();
  let rows = 0;
  for (const widget of widgets) {
    const [w, h] = fit(widget.size, cols);
    place: for (let y = 0; ; y++)
      for (let x = 0; x + w <= cols; x++) {
        let free = true;
        for (let j = 0; j < h && free; j++) for (let i = 0; i < w && free; i++) free = !taken.has(`${x + i},${y + j}`);
        if (!free) continue;
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) taken.add(`${x + i},${y + j}`);
        slots.set(widget.id, { x, y, w, h });
        rows = Math.max(rows, y + h);
        break place;
      }
  }
  return { slots, rows };
}

export const boxOf = (slot: Slot, cols: number, width: number) => {
  const col = (width - GAP * (cols - 1)) / cols;
  return {
    left: slot.x * (col + GAP),
    top: slot.y * (ROW + GAP),
    width: slot.w * col + (slot.w - 1) * GAP,
    height: slot.h * ROW + (slot.h - 1) * GAP,
  };
};

export function nearest(widgets: Placed[], moving: Placed, cols: number, width: number, cx: number, cy: number) {
  const rest = widgets.filter((w) => w.id !== moving.id);
  const now = widgets.findIndex((w) => w.id === moving.id);
  let best = { index: now < 0 ? rest.length : now, far: Infinity };
  for (let i = 0; i <= rest.length; i++) {
    const order = [...rest.slice(0, i), moving, ...rest.slice(i)];
    const box = boxOf(pack(order, cols).slots.get(moving.id)!, cols, width);
    const far = Math.hypot(box.left + box.width / 2 - cx, box.top + box.height / 2 - cy) - (i === now ? 12 : 0);
    if (far < best.far) best = { index: i, far };
  }
  return [...rest.slice(0, best.index), moving, ...rest.slice(best.index)];
}

export function nearestSize(sizes: Size[], cols: number, width: number, toW: number, toH: number): Size {
  let best = sizes[0]!;
  let least = Infinity;
  for (const size of sizes) {
    const [w, h] = fit(size, cols);
    const box = boxOf({ x: 0, y: 0, w, h }, cols, width);
    const off = Math.hypot(box.width - toW, box.height - toH);
    if (off < least - 0.5) {
      least = off;
      best = size;
    }
  }
  return best;
}
