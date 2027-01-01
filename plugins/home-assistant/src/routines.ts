import type { camera, Draft, scene, workflow } from '@labstead/sdk';
import type { House, Thing } from './house.ts';
import type { Trace } from './shapes.ts';
import { isGone, isKnown, numberOf, timeOf } from './states.ts';

type Link = (thing: Thing) => string;
type WorkflowItem = Draft<typeof workflow>;

const visible = ({ things }: House, ...domains: string[]) =>
  [...things.values()].filter(({ domain, hidden, quiet }) => domains.includes(domain) && !hidden && !quiet);

const own = new Set(['homeassistant', undefined]);
export const planScenes = (house: House) =>
  visible(house, 'scene', 'script').filter(
    ({ domain, platform, state }) => !isGone(state) && (domain === 'script' || own.has(platform) || isKnown(state)),
  );
export const sceneItems = (scenes: Thing[], link: Link): Draft<typeof scene>[] =>
  scenes.map((thing) => ({
    id: thing.id,
    name: thing.name,
    link: link(thing),
    room: thing.room,
    usedAt: timeOf(thing.domain === 'script' ? thing.state.a.last_triggered : thing.state.s),
  }));

export const planCameras = (house: House) => visible(house, 'camera');
export const cameraItems = (cameras: Thing[], link: Link): Draft<typeof camera>[] =>
  cameras.map((thing) => ({
    id: thing.id,
    name: thing.name,
    link: link(thing),
    state: isGone(thing.state) ? 'offline' : 'online',
    recording: isKnown(thing.state) ? thing.state.s === 'recording' : undefined,
  }));

export const planAutomations = (house: House) => visible(house, 'automation');
const isFailed = ({ script_execution, error }: Trace) => script_execution === 'error' || error !== undefined;
const startOf = ({ timestamp }: Trace) => timeOf(timestamp.start)!;

export function workflowItem(thing: Thing, traces: Trace[] = [], link: Link): WorkflowItem {
  const { state, id, name } = thing;
  const runs = traces.toSorted((a, b) => startOf(b) - startOf(a));
  const ended = runs.filter(({ timestamp }) => timestamp.finish !== null);
  const last = ended[0];
  const lastAt = timeOf(state.a.last_triggered);
  const isRunning = (numberOf(state.a.current) ?? 0) > 0;
  const result = last ? (isFailed(last) ? 'failed' : 'succeeded') : lastAt === undefined ? 'scheduled' : 'succeeded';
  return {
    id,
    name,
    link: link(thing),
    state: isRunning ? 'running' : result,
    enabled: state.s === 'on',
    lastAt,
    problem: isGone(state)
      ? 'The configuration has a mistake'
      : last && isFailed(last)
        ? (last.error ?? 'A step failed')
        : undefined,
    runs: ended.map((trace) => ({
      at: startOf(trace),
      result: isFailed(trace) ? 'failed' : 'succeeded',
      took: timeOf(trace.timestamp.finish)! - startOf(trace),
    })),
    cannot: isGone(state) ? ['run', 'enable', 'disable'] : [state.s === 'on' ? 'enable' : 'disable'],
  };
}
export const traceKey = ({ state }: Thing) => String(state.a.id ?? '');
