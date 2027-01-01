import type { Core } from '../core.ts';
import { product } from '../product.ts';
import type { Incidents } from './incidents.ts';
import type { Probe, Target } from './probe.ts';

const EVERY = 30_000;
const LOOK_AGAIN = 5000;
const LONGEST = 5000;
const FRESH = 4000;
const SUBJECT = 'internet';
const places: Target[] = ['1.1.1.1', '8.8.8.8', '9.9.9.9'].map((host) => ({ way: 'tcp', host, port: 443, path: '/' }));

export const createInternet = (core: Core, probe: Probe, incidents: Incidents) => {
  let timer: NodeJS.Timeout | undefined;
  let stopped = true;
  let first = 0;
  let failing: number | undefined;
  let offline = false;
  let since = Date.now();
  let seen = false;
  let lookedAt = 0;
  let looking: Promise<void> | undefined;

  const show = (latency?: number) =>
    core.items.apply({
      ...{ plugin: product.id, connection: 'checks', collector: SUBJECT, details: false, final: true },
      items: {
        internet: [
          {
            ...{ id: SUBJECT, name: 'Internet', state: offline ? 'offline' : 'online', since },
            ...(latency !== undefined && { latency: Math.round(latency * 10) / 10 }),
          },
        ],
      },
    });
  const reach = async () => {
    const answer = await probe(places[first]!, LONGEST);
    if (answer.ok) return answer.time;
    const others = places.map((place, at) => ({ place, at })).filter(({ at }) => at !== first);
    const answers = await Promise.all(
      others.map(async ({ place, at }) => ({ at, answer: await probe(place, LONGEST) })),
    );
    const found = answers.find((one) => one.answer.ok);
    if (found) first = found.at;
    return found?.answer.time;
  };
  const isFailing = () => offline || failing !== undefined;
  const look = () => {
    clearTimeout(timer);
    looking ??= round().finally(() => {
      looking = undefined;
    });
    return looking;
  };
  const round = async () => {
    const latency = await reach();
    if (stopped) return;
    const now = Date.now();
    lookedAt = now;
    let wait = EVERY;
    if (latency !== undefined) {
      if (offline || !seen) {
        offline = false;
        incidents.close(SUBJECT, now);
        since = now;
      }
      seen = true;
      failing = undefined;
      show(latency);
    } else if (seen && !offline) {
      if (failing === undefined) wait = LOOK_AGAIN;
      else {
        offline = true;
        since = failing;
        incidents.open(SUBJECT, { name: 'Internet', start: failing });
        show();
      }
      failing ??= now;
    } else if (offline) show();
    timer = setTimeout(look, wait * (0.95 + Math.random() * 0.1)).unref();
  };
  return {
    start() {
      stopped = false;
      const incident = incidents.current(SUBJECT);
      if (incident) {
        seen = offline = true;
        since = incident.start;
      }
      void look();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
    async isGone() {
      if (!isFailing() && seen && !stopped && Date.now() - lookedAt > FRESH) await look();
      return isFailing();
    },
  };
};
export type Internet = ReturnType<typeof createInternet>;
