import type { LogLine, LogQuery } from '@labstead/sdk';
import { complaintsOf, conditionOf, crashesBetween } from './apps.ts';
import type { AppSpec } from './homes/types.ts';
import { dice, pick, rhythmAt, seedOf } from './noise.ts';
import { DAY, MINUTE, SECOND } from './time.ts';
import type { World } from './world.ts';

const says: Record<string, string[]> = {
  homeassistant: [
    'device_tracker.phone changed to home',
    'sensor.ups_input_voltage changed to 233',
    'media_player.living_room changed to playing',
    'light.desk changed to on',
    'automation.evening_lights triggered by sunset',
  ],
  sonarr: [
    'Searching for 3 missing episodes',
    'RSS sync completed. Reports found: 75, grabbed: 0',
    'Completed download handling finished',
  ],
  radarr: ['Searching for 2 movies', 'RSS sync completed. Reports found: 61, grabbed: 0', 'Library refresh completed'],
  jellyfin: [
    'Playback started on Living room TV',
    'Library scan finished in 41s',
    'Direct play of a 4K movie to Living room TV',
    'WebSocket connected from phone',
  ],
  adguard: [
    'Blocked telemetry.example for living-tv',
    '214 queries answered from cache',
    'Filter lists updated, 1204112 rules',
  ],
  pihole: [
    'gravity blocked telemetry.example for living-tv',
    '214 queries answered from cache',
    'Gravity list up to date, 1318450 domains',
  ],
  forgejo: [
    'push to refs/heads/main',
    'Run 118 succeeded in 1m52s',
    'runner-1: task received',
    'Webhook delivered in 41ms',
  ],
  argocd: ['Comparison finished: 29 synced', 'resolved main to a new commit', 'sync of trails succeeded'],
  immich: [
    'Generated 12 thumbnails',
    'Face detection finished for 38 photos',
    'Asset uploaded from Phone',
    'Smart search index updated',
  ],
  nextcloud: [
    'cron.php finished in 2.1s',
    'File locked by Alex',
    'Preview generated for 6 files',
    'Calendar synced for Sam',
  ],
  paperless: ['Consuming scan_0412.pdf', 'Document added: Electricity invoice', 'Mail account checked, 0 new messages'],
  n8n: [
    'Workflow "Morning summary" scheduled for 07:00',
    'Execution data saved',
    'Workflow "New request" finished in 1.4s',
  ],
  qbittorrent: ['Peer discovery finished, 41 peers', 'Torrent finished checking', 'Listening on port 60418'],
  caddy: ['certificate for *.example.com valid', 'served key authentication', 'autosaved config'],
  traefik: ['Certificate for *.example.com is valid', 'Configuration reloaded', 'Router choir@kubernetes updated'],
  longhorn: ['volume media is healthy', 'volume files is healthy, 3 replicas', 'snapshot of git removed'],
};
const common = [
  'Configuration loaded',
  'Database connection established',
  'Scheduled task finished in 1.4s',
  'Cache refreshed',
  'Health check passed',
];
const calls: Record<string, string[]> = {
  jellyfin: ['GET /Sessions', 'GET /Items/Latest', 'POST /Sessions/Playing/Progress'],
  homeassistant: ['GET /api/states', 'POST /api/services/light/turn_on', 'GET /api/config'],
  caddy: ['GET /', 'GET /api/status', 'GET /remote.php/dav', 'POST /api/session'],
  traefik: ['GET /order', 'GET /ridge-loop', 'GET /concerts', 'POST /api/orders', 'GET /assets/app.js'],
  trails: ['GET /', 'GET /ridge-loop', 'GET /lake-path', 'POST /api/reviews'],
  bakery: ['GET /', 'GET /order', 'POST /api/orders', 'GET /opening-hours'],
};
const plainCalls = ['GET /', 'GET /api/status', 'GET /api/items', 'GET /healthz'];

const PACE = 11 * SECOND;
const START = 6 * SECOND;

function lineAt(world: World, spec: AppSpec, slot: number): LogLine | undefined {
  const seed = seedOf(`${world.home.id}.${spec.id}.log`);
  const time = slot * PACE + Math.floor(dice(seed, slot) * PACE);
  if (dice(seed + 1, slot) > 0.34 * rhythmAt(spec.rhythm ?? 'day', time)) return undefined;
  if (!['running', 'starting'].includes(conditionOf(world, spec, time).state)) return undefined;
  const from = spec.parts?.[0]?.id ?? spec.id;
  const own = complaintsOf(world).find(
    ({ app, perDay }) => app === spec.id && dice(seed + 2, slot) < (perDay * PACE) / DAY / 0.34,
  );
  if (own) return { time, level: own.level, from, text: own.sample };
  if (dice(seed + 3, slot) < 0.58) {
    const call = pick(calls[spec.id] ?? plainCalls, seed + 4, slot);
    const status = dice(seed + 5, slot) > 0.985 ? 404 : call.startsWith('POST') ? 201 : 200;
    const took = Math.round(4 + dice(seed + 6, slot) ** 4 * 380);
    return { time, level: status >= 400 ? 'warn' : 'info', from, text: `${call} ${status} ${took}ms` };
  }
  return {
    time,
    level: dice(seed + 7, slot) < 0.2 ? 'debug' : 'info',
    from,
    text: pick(says[spec.id] ?? common, seed + 8, slot),
  };
}

function eventLines(world: World, spec: AppSpec, from: number, to: number): LogLine[] {
  const crashes = crashesBetween(world, spec, from, to).flatMap(({ at, part, crash }): LogLine[] => [
    { time: at - 900, level: 'warn', from: part.id, text: 'Memory use is close to the limit' },
    {
      time: at,
      level: 'error',
      from: part.id,
      text: `Killed: ${crash.reason.toLowerCase()} (exit code ${crash.code})`,
    },
    { time: at + START, level: 'info', from: part.id, text: 'Starting' },
  ]);
  const start = world.store.get<number>(`starting:${spec.id}`);
  const stop = world.store.get(`stopped:${spec.id}`);
  const id = spec.parts?.[0]?.id ?? spec.id;
  const own: LogLine[] = [
    ...(start
      ? [
          { time: start.at, level: 'info' as const, from: id, text: 'Received SIGTERM, shutting down' },
          {
            time: start.at + start.value,
            level: 'info' as const,
            from: id,
            text: `${spec.name} is ready on port ${spec.port}`,
          },
        ]
      : []),
    ...(stop ? [{ time: stop.at, level: 'info' as const, from: id, text: 'Received SIGTERM, shutting down' }] : []),
  ];
  return [...crashes, ...own].filter(({ time }) => time! >= from && time! <= to);
}

const MOST = 2000;
const fits = ({ text, from }: LogLine, search: string | undefined) =>
  !search || `${from} ${text}`.toLowerCase().includes(search.toLowerCase());

export function linesBetween(
  world: World,
  specs: AppSpec[],
  from: number,
  to: number,
  { lines = 200, search }: LogQuery = {},
): LogLine[] {
  const most = Math.min(lines, MOST);
  const found: LogLine[] = specs
    .flatMap((spec) => eventLines(world, spec, from, to))
    .filter((line) => fits(line, search));
  const last = Math.floor(to / PACE);
  for (let slot = last; slot >= Math.floor(from / PACE) && found.length < most * 1.2 && last - slot < 20_000; slot--) {
    for (const spec of specs) {
      const line = lineAt(world, spec, slot);
      if (line && line.time! >= from && line.time! <= to && fits(line, search)) found.push(line);
    }
  }
  return found.sort((a, b) => a.time! - b.time!).slice(-most);
}

export async function* follow(
  reopen: () => Promise<World>,
  specs: (world: World) => AppSpec[],
  query: LogQuery,
  rest: (milliseconds: number) => Promise<void>,
): AsyncGenerator<LogLine> {
  let world = await reopen();
  const until = query.until ?? world.time;
  yield* linesBetween(world, specs(world), query.since ?? until - 2 * DAY, until, query);
  if (!query.follow) return;
  for (let seen = world.time; ; ) {
    await rest(1500);
    world = await reopen();
    yield* linesBetween(world, specs(world), seen + 1, world.time, { ...query, lines: MOST });
    seen = world.time;
    if (query.until !== undefined && seen > query.until + MINUTE) return;
  }
}
