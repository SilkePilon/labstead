import type { CameraLab } from './options.ts';
import type { Detection } from './shapes.ts';

interface Seen {
  count: number;
  last?: number;
  labels: Map<string, number>;
}

const PAGE = 500;
const MOST_PAGES = 20;

let day = 0;
let newest = 0;
let known = new Set<string>();
const seen = new Map<string, Seen>();

const startOfToday = () => new Date().setHours(0, 0, 0, 0) / 1000;
const seenBy = (camera: string) => {
  const found = seen.get(camera) ?? { count: 0, labels: new Map<string, number>() };
  seen.set(camera, found);
  return found;
};
const ask = (lab: CameraLab, query: Record<string, string | number>) =>
  lab.get<Detection[]>('/api/events', { query: { include_thumbnails: 0, ...query } });

async function readSince(lab: CameraLab, after: number): Promise<Detection[]> {
  const found: Detection[] = [];
  let before: number | undefined;
  for (let page = 0; page < MOST_PAGES; page++) {
    const list = await ask(lab, { after, limit: PAGE, ...(before === undefined ? {} : { before }) });
    found.push(...list);
    if (list.length < PAGE) break;
    before = list.at(-1)!.start_time;
  }
  return found;
}

export async function readDetections(lab: CameraLab, cameras: string[]): Promise<Map<string, Seen>> {
  const today = startOfToday();
  const isNewDay = today !== day;
  const fresh = await readSince(lab, isNewDay ? today : newest);
  if (isNewDay) {
    day = today;
    newest = today;
    known = new Set();
    for (const one of seen.values()) {
      one.count = 0;
      one.labels.clear();
    }
  }
  for (const { id, camera, label, start_time } of fresh) {
    if (known.has(id)) continue;
    known.add(id);
    const one = seenBy(camera);
    one.count++;
    one.labels.set(label, (one.labels.get(label) ?? 0) + 1);
    one.last = Math.max(one.last ?? 0, start_time);
    newest = Math.max(newest, start_time);
  }
  for (const camera of cameras) {
    if (seen.has(camera)) continue;
    const [last] = await ask(lab, { camera, limit: 1 });
    seenBy(camera).last = last?.start_time;
  }
  return seen;
}
