import type { Draft } from '@labstead/sdk';
import type {
  adblock,
  certificate,
  device,
  guard,
  internet,
  route,
  signIn,
  threat,
  tunnel,
  vpn,
} from '@labstead/sdk/kinds';
import { answerTime, conditionOf, hostOf, incidentsBetween, reachOf } from './apps.ts';
import type { AppSpec, DeviceSpec } from './homes/types.ts';
import { dice, level, seedOf, today } from './noise.ts';
import { sessionsAt } from './sessions.ts';
import { DAY, dayOf, FIRST_DAY, HOUR, hourOf, MINUTE, startOfDay } from './time.ts';
import type { World } from './world.ts';

const MBIT = 125_000;

const outageAt = (time: number) =>
  incidentsBetween(time - 4 * HOUR, time).find(({ id, until }) => id !== 'maintenance' && time < until);
export const internetLatency = (time: number) =>
  outageAt(time)
    ? undefined
    : level('wan.latency', 9, time, { rhythm: 'evening', follows: 0.12, sway: 0.1, jitter: 0.14, bursts: 0.9 });
export const internetDown = (time: number) =>
  outageAt(time)
    ? 0
    : level('wan.down', 18, time, { rhythm: 'evening', follows: 0.8, sway: 0.7, jitter: 0.3, bursts: 3 }) * MBIT;
export const internetUp = (time: number) => {
  const away = sessionsAt(time)
    .filter(({ seat }) => seat.screen === 'phone')
    .reduce((sum, { seat }) => sum + seat.rate, 0);
  return outageAt(time)
    ? 0
    : (level('wan.up', 7, time, { rhythm: 'visitors', follows: 0.6, sway: 0.5, jitter: 0.3, bursts: 1.6 }) + away) *
        MBIT;
};
const testedAt = (world: World) => world.store.get(`speedtest`)?.at ?? world.time - (world.time % (6 * HOUR));
export const testedDown = (time: number) =>
  level('wan.test.down', 912, time - (time % (6 * HOUR)), { follows: 0, sway: 0.05 }) * MBIT;
export const testedUp = (time: number) =>
  level('wan.test.up', 468, time - (time % (6 * HOUR)), { follows: 0, sway: 0.06 }) * MBIT;
export const internets = (world: World): Draft<typeof internet> => {
  const { time } = world;
  const outage = outageAt(time);
  const [last] = incidentsBetween(time - 120 * DAY, time).filter(({ id }) => id !== 'maintenance');
  return {
    id: 'internet',
    name: 'Internet',
    state: outage ? 'offline' : 'online',
    since: outage?.at ?? last?.until ?? FIRST_DAY - 60 * DAY,
    latency: internetLatency(time),
    download: internetDown(time),
    upload: internetUp(time),
    publicIp: '203.0.113.24',
    provider: 'Example Fiber',
    testedAt: testedAt(world),
    testDownload: testedDown(testedAt(world)),
    testUpload: testedUp(testedAt(world)),
  };
};

const perDay = (spec: AppSpec) => 300 + (seedOf(spec.id) % 2600);
export const routeRequests = (spec: AppSpec, time: number) =>
  today(`${spec.id}.requests`, perDay(spec), time, 'visitors');
export const routeErrors = (spec: AppSpec, time: number) =>
  Math.round(today(`${spec.id}.requests`, perDay(spec), time, 'visitors') * 0.002);
export const routed = (world: World) => world.apps.filter((spec) => hostOf(world, spec) !== undefined);
export const routes = (world: World): Draft<typeof route>[] =>
  routed(world).map((spec) => {
    const reach = reachOf(world, spec);
    const { state } = conditionOf(world, spec);
    const minutes = seedOf(spec.id) % 50;
    return {
      id: spec.id,
      name: hostOf(world, spec)!,
      app: spec.id,
      link: `https://${hostOf(world, spec)}`,
      state,
      host: hostOf(world, spec)!,
      target: `${spec.id}:${spec.port}`,
      reach,
      protection: spec.protection ?? 'none',
      encrypted: true,
      requests: routeRequests(spec, world.time),
      errors: routeErrors(spec, world.time),
      responseTime: answerTime(world, spec, world.time),
      usedAt: world.time - minutes * MINUTE,
      outsideUsedAt:
        reach === 'public'
          ? spec.unusedOutside
            ? FIRST_DAY - spec.unusedOutside * DAY
            : world.time - (minutes + 20) * MINUTE
          : undefined,
    };
  });

export const tunnels = (world: World): Draft<typeof tunnel>[] => [
  {
    id: 'home',
    name: world.isCluster ? 'cluster' : 'home',
    state: 'running',
    connections: 4,
    hosts: routes(world).filter(({ reach }) => reach === 'public').length,
    places: ['AMS', 'FRA'],
    since: FIRST_DAY - 12 * DAY,
    version: '2026.12.1',
  },
];

export const signInCount = (time: number) => today('sign-ins', 46, time, 'evening');
export const failedSignIns = (time: number) => today('failed-sign-ins', 5, time, 'visitors');
const guesses = ['admin', 'root', 'alex', 'test', 'administrator', 'sam'];
export const signIns = (world: World): Draft<typeof signIn>[] => {
  const { time } = world;
  const failed = guesses.map((user, index) => ({
    at: startOfDay(dayOf(time)) - index * 7 * HOUR - 2 * HOUR,
    user,
    address: `203.0.113.${20 + index * 11}`,
  }));
  return [
    {
      id: 'sign-in',
      name: 'authentik',
      logo: 'authentik',
      state: 'running',
      version: '2026.11.1',
      users: 6,
      unsafe: 2,
      unsafeUsers: ['robin', 'sam'],
      signIns: signInCount(time),
      failures: failedSignIns(time),
      failed,
      failedAt: failed[0]!.at,
      apps: 9,
      parts: [
        { name: 'Worker', running: true, version: '2026.11.1' },
        { name: 'Outpost', running: true, version: '2026.11.1' },
      ],
    },
  ];
};

export const attackCount = (time: number) => today('attacks', 24, time, 'visitors');
export const listedCount = (time: number) => 15_200 + (dayOf(time) % 9) * 37;
const attackers: [name: string, country: string, network: string, reason: string, attempts: number][] = [
  ['203.0.113.47', 'US', 'Example Cloud', 'SSH password guessing', 64],
  ['198.51.100.23', 'BR', 'Example Telecom', 'Search for weak spots in websites', 41],
  ['203.0.113.190', 'VN', 'Example Broadband', 'SSH password guessing', 18],
  ['198.51.100.161', 'DE', 'Example Hosting', 'Too many wrong passwords', 9],
  ['203.0.113.8', 'IN', 'Example Networks', 'Port scan', 120],
  ['198.51.100.77', 'FR', 'Example Hosting', 'Search for WordPress', 33],
];
export const threats = (world: World): Draft<typeof threat>[] =>
  attackers
    .filter(([name]) => !world.store.get(`unblocked:${name}`))
    .map(([name, country, network, reason, attempts], index) => {
      const since = startOfDay(dayOf(world.time)) - index * 3 * HOUR - 17 * MINUTE;
      const shared = { id: name, name, country, network, reason, attempts, since, until: since + 3 * DAY };
      return { ...shared, state: 'blocked', type: 'address', guard: 'guard', target: 'home' };
    });
export const guards = (world: World): Draft<typeof guard>[] => [
  {
    id: 'guard',
    name: 'CrowdSec',
    logo: 'crowdsec',
    state: 'running',
    version: '1.7.4',
    blocked: threats(world).length,
    listed: listedCount(world.time),
    alerts: attackCount(world.time),
    parts: [{ name: 'Firewall', running: true, version: '0.0.34', seenAt: world.time - MINUTE }],
  },
];

const LIFE = 90;
const RENEW = 60;
export const certificates = (world: World): Draft<typeof certificate>[] => {
  const inside = world.isCluster ? 'cluster.example' : 'home.example';
  const make = (id: string, hosts: string[], offset: number, extra: Partial<Draft<typeof certificate>> = {}) => {
    const renewed = world.store.get(`renew:${id}`)?.at;
    const issuedAt = renewed ?? startOfDay(dayOf(world.time) - ((dayOf(world.time) + offset) % RENEW));
    return {
      id,
      name: hosts[0]!,
      hosts,
      issuedAt,
      expiresAt: issuedAt + LIFE * DAY,
      issuer: "Let's Encrypt",
      renews: true,
      fingerprint: `${seedOf(`${id}${issuedAt}`).toString(16)}${seedOf(id).toString(16)}`,
      ...extra,
    };
  };
  const byHand = world.store.has('renew:printer')
    ? {}
    : {
        issuer: 'Own certificate authority',
        renews: false,
        problem: 'Renewed by hand',
        issuedAt: startOfDay(dayOf(world.time) - 356),
        expiresAt: startOfDay(dayOf(world.time) + 9),
      };
  return [
    make('public', ['*.example.com', 'example.com'], 11),
    make('inside', [`*.${inside}`], 37),
    make('printer', [`printer.${inside}`], 3, byHand),
  ];
};

const adState = (world: World) => world.store.get<number | null>('adblock:paused');
const isPaused = (world: World, time: number) => {
  const mark = adState(world);
  return mark !== undefined && mark.at <= time && (mark.value === null || time < mark.at + mark.value);
};
export const adQueries = (world: World, time: number) => today('dns', world.home.adblock.queries, time, 'day', 0.15);
export const adBlocked = (world: World, time: number) => {
  const share = world.home.adblock.share * (0.9 + dice(seedOf('dns.share'), dayOf(time)) * 0.2);
  return Math.round(adQueries(world, time) * share);
};
export const adblocks = (world: World): Draft<typeof adblock> => {
  const { home, time } = world;
  const app = home.adblock.app;
  const mark = adState(world);
  const paused = isPaused(world, time);
  const { state } = conditionOf(world, world.app(app));
  return {
    id: 'adblock',
    name: home.adblock.name,
    app,
    logo: world.app(app).logo,
    state: state === 'running' && paused ? 'stopped' : state,
    pausedUntil: paused && mark?.value ? mark.at + mark.value : undefined,
    queries: adQueries(world, time),
    blocked: adBlocked(world, time),
    clients: home.devices.length + 14,
    listed: home.adblock.listed + world.store.list('domain:').length,
    listsAt: world.store.get('lists')?.at ?? startOfDay(dayOf(time - 4 * HOUR)) + 4 * HOUR,
  };
};

const asked: [domain: string, share: number, blocked: boolean][] = [
  ['telemetry.example', 0.061, true],
  ['ads.example.net', 0.048, true],
  ['metrics.example.org', 0.032, true],
  ['tracker.example.net', 0.021, true],
  ['pixel.example.org', 0.014, true],
  ['updates.example.com', 0.082, false],
  ['time.example.org', 0.057, false],
  ['photos.example.com', 0.044, false],
  ['push.example.net', 0.036, false],
  ['weather.example.org', 0.019, false],
];
export const topDomains = (world: World) => {
  const queries = adQueries(world, world.time);
  return asked.map(([domain, share, blocked]) => {
    const mark = world.store.get<'allowed' | 'blocked'>(`domain:${domain}`)?.value;
    return {
      domain,
      queries: Math.round(queries * share),
      blocked: mark === undefined ? blocked : mark === 'blocked',
    };
  });
};

const ipOf = (world: World, spec: DeviceSpec) =>
  `${spec.network === 'private' ? '203.0.113' : world.isCluster ? '198.51.100' : '192.0.2'}.${60 + world.home.devices.indexOf(spec)}`;
export const topClients = (world: World) => {
  const queries = adQueries(world, world.time);
  const known = world.home.devices.filter(({ id, network }) => network !== 'private' && !world.is('device', id));
  const weights = known.map(({ id }) => 1 + (seedOf(id) % 7));
  const all = weights.reduce((sum, one) => sum + one, 0) / 0.62;
  const list = known.map((spec, i) => {
    const own = Math.round((queries * weights[i]!) / all);
    return {
      name: spec.name,
      ip: ipOf(world, spec),
      queries: own,
      blocked: Math.round(own * (0.08 + (seedOf(spec.id) % 5) / 20)),
    };
  });
  if (!world.isCluster) return list;
  const rest = Math.round(queries * 0.3);
  return [...list, { name: '10.42.0.0', ip: '10.42.0.0', queries: rest, blocked: Math.round(rest * 0.2) }];
};

const isAway = ({ away }: DeviceSpec, time: number) => {
  if (!away) return false;
  const hour = hourOf(time);
  const [from, to] = away;
  return from < to ? hour >= from && hour < to : hour >= from || hour < to;
};
const isBlocked = (world: World, spec: DeviceSpec) =>
  world.store.get<boolean>(`blocked:${spec.id}`)?.value ?? spec.blocked ?? false;
const watching = (spec: DeviceSpec, time: number) =>
  sessionsAt(time).find(({ seat }) => seat.id === spec.id)?.seat.rate ?? 0;
const online = (world: World, spec: DeviceSpec, time: number) =>
  !spec.offline && !isBlocked(world, spec) && !isAway(spec, time);
export const deviceOf = (world: World, id: string) => world.home.devices.find((one) => one.id === id)!;
export const deviceDown = (world: World, spec: DeviceSpec, time: number) =>
  online(world, spec, time)
    ? (level(`${spec.id}.down`, spec.down, time, { rhythm: 'evening', follows: 0.7, sway: 0.6 }) +
        watching(spec, time)) *
      MBIT
    : 0;
export const deviceUp = (world: World, spec: DeviceSpec, time: number) =>
  online(world, spec, time) ? level(`${spec.id}.up`, spec.up, time, { follows: 0.5, sway: 0.5 }) * MBIT : 0;
export const deviceLatency = (world: World, spec: DeviceSpec, time: number) =>
  online(world, spec, time) ? level(`${spec.id}.latency`, spec.latency, time, { follows: 0.1, sway: 0.2 }) : undefined;
export const deviceQueries = (spec: DeviceSpec, time: number) =>
  today(`${spec.id}.dns`, 400 + (seedOf(spec.id) % 4200), time);
export const devices = (world: World): Draft<typeof device>[] =>
  world.home.devices
    .filter(({ id }) => !world.is('device', id))
    .map((spec) => {
      const { time } = world;
      const isOnline = online(world, spec, time);
      return {
        id: spec.id,
        name: spec.name,
        state: isBlocked(world, spec) ? 'blocked' : isOnline ? 'online' : 'offline',
        type: spec.type,
        network: spec.network,
        connection: isOnline ? spec.connection : undefined,
        through: isOnline ? spec.through : undefined,
        latency: deviceLatency(world, spec, time),
        signal:
          spec.network === 'wifi' && isOnline
            ? Math.min(100, level(`${spec.id}.signal`, 72, time, { follows: 0, sway: 0.15 }))
            : undefined,
        download: deviceDown(world, spec, time),
        upload: deviceUp(world, spec, time),
        owner: spec.owner,
        os: spec.os,
        lastSeenAt: isOnline
          ? time
          : spec.offline
            ? startOfDay(dayOf(time) - 2) + 19 * HOUR
            : startOfDay(dayOf(time)) +
              ((spec.away?.[0] ?? 0) - (hourOf(time) < (spec.away?.[0] ?? 0) ? 24 : 0)) * HOUR,
        addedAt: startOfDay(dayOf(FIRST_DAY) - 90 - (seedOf(spec.id) % 300)),
        shares: spec.shares,
        apps: world.store.get<string[]>(`allowed:${spec.id}`)?.value ?? spec.apps,
        queries: deviceQueries(spec, time),
        blocked: Math.round(deviceQueries(spec, time) * 0.17),
        macs: [`02:00:00:00:1${world.isCluster ? 1 : 0}:${(seedOf(spec.id) % 256).toString(16).padStart(2, '0')}`],
        hostnames: [spec.id],
        ips: [ipOf(world, spec)],
      };
    });

const servers = [
  { id: 'nl-1', name: 'Amsterdam', country: 'Netherlands', latency: 11, load: 34, port: 48_213 },
  { id: 'be-1', name: 'Brussels', country: 'Belgium', latency: 14, load: 22, port: 51_877 },
  { id: 'de-1', name: 'Frankfurt', country: 'Germany', latency: 17, load: 41, port: 39_264 },
  { id: 'ch-1', name: 'Zurich', country: 'Switzerland', latency: 24, load: 19, port: 60_418 },
];
export const nextServer = (id: string) =>
  servers[(servers.findIndex((server) => server.id === id) + 1) % servers.length]!.id;
export const vpnServer = (world: World) => world.store.get<string>('vpn:server')?.value ?? 'ch-1';
export const isServer = (id: string) => servers.some((server) => server.id === id);
export const vpnLatency = (world: World, time: number) =>
  level('vpn.latency', servers.find(({ id }) => id === vpnServer(world))!.latency, time, {
    rhythm: 'evening',
    follows: 0.15,
    sway: 0.15,
  });
export const vpns = (world: World): Draft<typeof vpn>[] => {
  const app = world.app(world.home.vpn.app);
  const server = servers.find(({ id }) => id === vpnServer(world))!;
  const stopped = world.store.has('vpn:stopped');
  const { state, since } = conditionOf(world, app);
  return [
    {
      id: 'gluetun',
      name: 'Gluetun',
      logo: 'gluetun',
      app: app.id,
      state: stopped ? 'stopped' : state,
      since: Math.max(since, world.store.get('vpn:server')?.at ?? 0),
      provider: world.home.vpn.provider,
      server: server.name,
      country: server.country,
      publicIp: `203.0.113.${100 + servers.indexOf(server)}`,
      port: server.port,
      latency: stopped ? undefined : vpnLatency(world, world.time),
      apps: [app.id],
      killSwitch: true,
      servers: servers.map(({ port: _port, ...one }) => ({
        ...one,
        load: Math.min(100, level(`vpn.${one.id}`, one.load, world.time, { rhythm: 'evening', follows: 0.4 })),
      })),
    },
  ];
};
