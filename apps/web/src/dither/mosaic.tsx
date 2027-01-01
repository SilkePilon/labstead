import {
  type PointerEvent,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { useFormat } from '../format';
import { Icon, isIcon } from '../ui/icon';
import { type Turn, useWheel } from '../ui/wheel';
import type { Folder, Thing } from '../widgets/storage/use-space';
import { freshness } from '../widgets/storage/use-space';
import { Dither, useTone, Zoom } from './charts';
import { type Frame, hex, mix, type Paint, pass8, type Rgb, still, WHITE } from './engine';
import { noise } from './noise';
import { type Rect, snap, squarify } from './squarify';

export interface Tile extends Rect {
  id: string;
  folder: string;
  group: string;
  thing: Thing;
}
interface Head extends Rect {
  id: string;
  name: string;
  bytes: number;
  icon?: string;
}
interface Scene {
  key: string;
  scope: string | null;
  heads: Head[];
  tiles: Tile[];
  boxes: Map<string, Rect>;
}
const AMBER = hex('#e5a95e');
const TIME = 420;
const HEAD = 21;

function useCells() {
  const host = useRef<HTMLDivElement>(null);
  const zoom = useContext(Zoom);
  const [cells, set] = useState({ cols: 0, rows: 0, size: 2 });
  useLayoutEffect(() => {
    const node = host.current!;
    const read = () => {
      const dpr = devicePixelRatio || 1;
      const size = Math.max(1, Math.round(2 * dpr)) / dpr / zoom;
      const cols = Math.ceil(node.clientWidth / size - 0.01);
      const rows = Math.ceil(node.clientHeight / size - 0.01);
      set((now) => (now.cols === cols && now.rows === rows && now.size === size ? now : { cols, rows, size }));
    };
    read();
    const watch = new ResizeObserver(read);
    watch.observe(node);
    return () => watch.disconnect();
  }, [zoom]);
  return { host, ...cells };
}

let pen2d: CanvasRenderingContext2D | null = null;
const lengths = new Map<string, number>();
function wordWidth(text: string) {
  if (!lengths.has(text)) {
    pen2d ??= document.createElement('canvas').getContext('2d');
    if (!pen2d) return text.length * 7;
    pen2d.font = `500 12.5px ${getComputedStyle(document.body).fontFamily}`;
    lengths.set(text, pen2d.measureText(text).width + 0.5);
  }
  return lengths.get(text)!;
}

const SMALLEST = 14;
const sum = (list: readonly Thing[]) => list.reduce((total, { bytes }) => total + bytes, 0);
function gather({ key, kids, name, bytes, used, changed }: Folder, least: number): Thing[] {
  if (!kids.length) return [{ key: `${key}/all`, name, bytes, used, changed, kids: [] }];
  const small = kids.filter((thing) => !thing.many && !thing.unused && thing.bytes < least);
  if (small.length < 2) return kids;
  const rest = kids.find((thing) => thing.many);
  const many = (rest?.many ?? 0) + small.length;
  return [
    ...kids.filter((thing) => !thing.many && !small.includes(thing)),
    { key: `${key}/rest`, name: 'Smaller items', bytes: (rest?.bytes ?? 0) + sum(small), used: null, many, kids: [] },
  ];
}
const sized = <T extends { bytes: number }>(list: readonly T[]) => list.map((one) => ({ ...one, gb: one.bytes }));

function setOut(
  folders: readonly Folder[],
  scope: string | null,
  cols: number,
  rows: number,
  size: number,
  labels: boolean,
): Scene {
  const one = folders.find(({ key }) => key === scope);
  const scene: Scene = {
    scope: one ? scope : null,
    key: `${scope}|${folders.reduce((total, { kids }) => total + kids.length, 0)}`,
    heads: [],
    tiles: [],
    boxes: new Map(),
  };
  if (cols < 4 || rows < 4) return scene;
  const strip = Math.round(HEAD / size);
  const least = (SMALLEST * folders.reduce((total, { bytes }) => total + bytes, 0)) / (cols * rows);
  const groups = (
    one
      ? gather(one, (SMALLEST * one.bytes) / (cols * rows)).map((thing) => ({
          id: thing.key,
          name: thing.name,
          bytes: thing.bytes,
          icon: undefined,
          folder: one.key,
          kids: !thing.many && !thing.unused && thing.kids.length ? thing.kids : [thing],
        }))
      : folders.map((folder) => ({
          id: folder.key,
          name: folder.name,
          bytes: folder.bytes,
          icon: folder.icon,
          folder: folder.key,
          kids: gather(folder, least),
        }))
  ).filter(({ bytes }) => bytes > 0);
  const gap = labels ? 3 : 2;
  for (const group of squarify(sized(groups), { x: 0, y: 0, w: cols + gap, h: rows + gap })) {
    const box = snap(group, gap);
    const wide = box.w * size;
    const named = labels && box.h * size >= 42 && wide >= (group.icon ? 18 : wordWidth(group.name));
    const area = named ? { ...box, y: box.y + strip, h: box.h - strip } : box;
    if (named) scene.heads.push({ ...box, id: group.id, name: group.name, bytes: group.bytes, icon: group.icon });
    scene.boxes.set(group.id, area);
    const kids = sized(group.kids.filter(({ bytes }) => bytes > 0)).sort((a, b) => b.gb - a.gb);
    for (const thing of squarify(kids, { ...area, w: area.w + 1, h: area.h + 1 }))
      scene.tiles.push({ ...snap(thing, 1), id: thing.key, folder: group.folder, group: group.id, thing });
  }
  return scene;
}

function useShift(next: Scene) {
  const last = useRef(next);
  const move = useRef<{ from: Scene; since: number } | null>(null);
  const [, beat] = useReducer((n: number) => n + 1, 0);
  if (last.current !== next) {
    if (last.current.key !== next.key && last.current.tiles.length && !still())
      move.current = { from: last.current, since: performance.now() };
    last.current = next;
  }
  useEffect(() => {
    if (!move.current) return;
    let id = requestAnimationFrame(function run() {
      if (!move.current) return;
      if (performance.now() - move.current.since >= TIME) move.current = null;
      else id = requestAnimationFrame(run);
      beat();
    });
    return () => cancelAnimationFrame(id);
  }, [next]);
  const t = move.current ? Math.min(1, (performance.now() - move.current.since) / TIME) : 1;
  return { from: move.current?.from ?? null, t: 1 - (1 - t) ** 3 };
}

const SHINE = Float32Array.from({ length: 4096 }, (_, n) => {
  const own = noise(n * 1.37, 5);
  return own > 0.74 ? 0.85 : own > 0.5 ? 0.5 : 0.24;
});
interface Pen {
  tone: Rgb;
  only: boolean;
  going: (thing: Thing) => boolean;
  hover: string | null;
  focus: string | null;
  tick: number;
  round: boolean;
  mask?: (x: number, y: number) => boolean;
}
function fill(
  frame: Frame,
  box: Rect,
  { thing, group }: Pick<Tile, 'thing' | 'group'>,
  strength: number,
  { tone, only, going, hover, focus, tick, round, mask }: Pen,
) {
  const ink = thing.unused ? AMBER : tone;
  const lit = hover === thing.key;
  const leaving = going(thing);
  const dim = strength * ((only && !thing.unused) || (focus && focus !== group) ? 0.3 : 1);
  const force = lit ? 1 : freshness(thing);
  const x0 = Math.round(box.x);
  const y0 = Math.round(box.y);
  const w = Math.max(1, Math.round(box.w));
  const h = Math.max(1, Math.round(box.h));
  if (x0 >= frame.width || y0 >= frame.height || x0 + w <= 0 || y0 + h <= 0) return;
  if (thing.many) {
    const step = Math.max(2, Math.min(9, Math.floor(Math.sqrt(((w + 1) * (h + 1)) / thing.many))));
    const across = Math.max(1, Math.floor((w + 1) / step));
    for (let y = 0; y < h; y++) {
      if (y % step === step - 1) continue;
      for (let x = 0; x < w; x++) {
        if (x % step === step - 1 || x >= across * step) continue;
        if (mask && !mask(x0 + x, y0 + y)) continue;
        const n = Math.floor(y / step) * across + Math.floor(x / step);
        frame.dot(x0 + x, y0 + y, ink, Math.min(1, SHINE[n % 4096]! * (lit ? 1.4 : 1)) * dim);
      }
    }
    return;
  }
  const r = round ? Math.min(2, Math.min(w, h) / 3) : 0;
  for (let y = 0; y < h; y++) {
    const down = (y + 0.5) / h;
    for (let x = 0; x < w; x++) {
      const cx = Math.max(r - x - 0.5, x + 0.5 - (w - r), 0);
      const cy = Math.max(r - y - 0.5, y + 0.5 - (h - r), 0);
      if (r && Math.hypot(cx, cy) > r) continue;
      const px = x0 + x;
      const py = y0 + y;
      if (mask && !mask(px, py)) continue;
      if (leaving && noise(px * 0.9 + tick * 0.7, py * 0.7) > 0.52) continue;
      frame.dot(px, py, ink, (lit ? 0.3 : 0.13) * dim);
      const level = thing.live
        ? 0.3 + 0.55 * (0.5 + 0.5 * Math.sin((px + py - tick * 2) * 0.24))
        : force * (0.28 + 0.72 * (1 - down));
      if (pass8(px, py, level)) frame.dot(px, py, lit ? mix(ink, WHITE, 0.7) : ink, (0.5 + 0.46 * force) * dim);
    }
  }
}

const between = (a: Rect, b: Rect, t: number): Rect => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  w: a.w + (b.w - a.w) * t,
  h: a.h + (b.h - a.h) * t,
});
const within = (outer: Rect, inner: Rect, now: Rect): Rect => ({
  x: now.x + ((inner.x - outer.x) / outer.w) * now.w,
  y: now.y + ((inner.y - outer.y) / outer.h) * now.h,
  w: (inner.w / outer.w) * now.w,
  h: (inner.h / outer.h) * now.h,
});
function dive(frame: Frame, wide: Scene, near: Scene, depth: number, pen: Pen) {
  const full = { x: 0, y: 0, w: frame.width, h: frame.height };
  const start = wide.boxes.get(near.scope!) ?? full;
  const now = between(start, full, depth);
  const mixed = (x: number, y: number) => pass8(x, y, depth);
  for (const tile of wide.tiles) {
    const own = tile.folder === near.scope;
    fill(
      frame,
      within(start, tile, now),
      tile,
      own ? 1 : 1 - depth,
      own ? { ...pen, mask: (x, y) => !mixed(x, y) } : pen,
    );
  }
  for (const tile of near.tiles) fill(frame, within(full, tile, now), tile, 1, { ...pen, mask: mixed });
}

const never = () => false;
const rounded = () => document.documentElement.dataset.corners !== 'none';
export function Mosaic({
  folders,
  scope = null,
  only = false,
  focus = null,
  going = never,
  labels = false,
  onHover,
  onPick,
  onTurn,
  className,
}: {
  folders: readonly Folder[];
  scope?: string | null;
  only?: boolean;
  focus?: string | null;
  going?: (thing: Thing) => boolean;
  labels?: boolean;
  onHover?: (tile: Tile | null) => void;
  onPick?: (tile: Tile) => void;
  onTurn?: (steps: number, tile: Tile | null) => void;
  className?: string;
}) {
  const format = useFormat();
  const { host, cols, rows, size } = useCells();
  const tone = useTone();
  const [over, setOver] = useState<Tile | null>(null);
  const scene = useMemo(
    () => setOut(folders, scope, cols, rows, size, labels),
    [folders, scope, cols, rows, size, labels],
  );
  const { from, t } = useShift(scene);
  const before = useMemo(() => new Map(from?.tiles.map((tile) => [tile.id, tile])), [from]);
  const paint: Paint = (frame, tick) => {
    const pen: Pen = { tone, only, going, hover: over?.id ?? null, focus, tick, round: rounded() };
    if (!from) for (const tile of scene.tiles) fill(frame, tile, tile, 1, pen);
    else if (from.scope === scene.scope)
      for (const tile of scene.tiles) {
        const old = before.get(tile.id);
        fill(frame, old ? between(old, tile, t) : tile, tile, old ? 1 : t, pen);
      }
    else if (!from.scope) dive(frame, from, scene, t, pen);
    else if (!scene.scope) dive(frame, scene, from, 1 - t, pen);
    else {
      const mixed = (x: number, y: number) => pass8(x, y, t);
      for (const tile of from.tiles) fill(frame, tile, tile, 1, { ...pen, mask: (x, y) => !mixed(x, y) });
      for (const tile of scene.tiles) fill(frame, tile, tile, 1, { ...pen, mask: mixed });
    }
  };
  const find = (event: { clientX: number; clientY: number }): Tile | null => {
    const box = host.current!.getBoundingClientRect();
    const x = ((event.clientX - box.left) / box.width) * cols;
    const y = ((event.clientY - box.top) / box.height) * rows;
    const hit = scene.tiles.find((b) => x >= b.x - 0.5 && x < b.x + b.w + 1 && y >= b.y - 0.5 && y < b.y + b.h + 1);
    if (hit) return hit;
    const head = scene.heads.find((b) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h);
    return head ? (scene.tiles.find((b) => b.group === head.id) ?? null) : null;
  };
  const turn: Turn | undefined = onTurn && ((steps, event) => onTurn(steps, find(event)));
  useWheel(host, turn, { pause: 300 });
  const point = (tile: Tile | null) => {
    if (tile?.id === over?.id) return;
    setOver(tile);
    onHover?.(tile);
  };
  const read = (event: PointerEvent) => point(find(event));
  const live = folders.some(
    (folder) => (!scope || folder.key === scope) && folder.kids.some((thing) => thing.live || going(thing)),
  );
  return (
    <div
      ref={host}
      className={`mosaic${onPick ? ' can-open' : ''}${className ? ` ${className}` : ''}`}
      onPointerMove={read}
      onPointerDown={read}
      onPointerLeave={() => point(null)}
      onClick={(event) => {
        const tile = onPick && find(event);
        if (!tile) return;
        event.stopPropagation();
        onPick(tile);
      }}
    >
      <Dither paint={paint} live={live} className="fill" />
      {labels &&
        scene.heads.map((head) => {
          const wide = head.w * size;
          const long = wordWidth(head.name);
          const name = wide >= long;
          const icon = isIcon(head.icon) && (!name || wide >= long + 21) ? head.icon : undefined;
          const text = format.bytes(head.bytes);
          return (
            <p
              key={`${scope}${head.id}`}
              data-dim={(focus && focus !== head.id) || undefined}
              style={{ left: head.x * size, top: head.y * size, width: wide + 4 }}
            >
              {icon && <Icon name={icon} size={14} />}
              {name && <b>{head.name}</b>}
              {name && wide >= long + (icon ? 21 : 0) + wordWidth(text) + 6 && <span className="tab">{text}</span>}
            </p>
          );
        })}
    </div>
  );
}

export function Swatch({ thing }: { thing: Thing }) {
  const tone = useTone();
  const paint: Paint = (frame, tick) =>
    fill(frame, { x: 0, y: 0, w: frame.width, h: frame.height }, { group: thing.key, thing }, 1, {
      ...{ tone, only: false, going: never, hover: null, focus: null },
      tick,
      round: rounded(),
    });
  return (
    <span className="map-swatch">
      <Dither paint={paint} live={thing.live} className="fill" />
    </span>
  );
}
