import type { Draft, StandardKinds } from '@labstead/sdk';
import type { Home } from './homes.ts';
import { noise, seedOf } from './noise.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const GB = 1e9;
const MBIT = 125_000;
type Items = { [K in keyof StandardKinds]?: Draft<StandardKinds[K]>[] };
type Entry = { id: string } & Record<string, unknown>;
type Board = Home['boards'][number];

export const houseKinds = [
  'stream',
  'download',
  'missing',
  'release',
  'request',
  'light',
  'scene',
  'sensor',
  'camera',
  'printer',
  'adblock',
  'device',
  'vpn',
  'route',
  'certificate',
  'site',
  'post',
  'workflow',
  'agent',
  'syncFolder',
  'quota',
  'folder',
] as const satisfies (keyof StandardKinds)[];
export const isHouse = (name: string) => name.startsWith('house');

const midnight = (now: number) => now - (now % DAY) - HOUR;
function full(now: number): Items {
  const today = midnight(now);
  return {
    stream: [
      {
        id: 'sintel',
        name: 'Sintel',
        app: 'jellyfin',
        type: 'movie',
        user: 'Sam',
        device: 'Living room TV',
        screen: 'tv',
        position: 492_000,
        length: 888_000,
        quality: '4K',
        method: 'direct',
        bandwidth: 31 * MBIT,
        video: 'HEVC, HDR',
        audio: 'TrueHD 7.1',
        subtitles: 'Dutch',
      },
      {
        id: 'cosmos',
        name: 'Cosmos Laundromat',
        app: 'jellyfin',
        type: 'movie',
        user: 'Robin',
        device: 'Phone',
        screen: 'phone',
        position: 262_000,
        length: 730_000,
        quality: '720p',
        method: 'transcoding',
        reason: 'Bandwidth limit on mobile data',
        bandwidth: 4 * MBIT,
        video: 'H.264',
        audio: 'AAC stereo',
        subtitles: 'Off',
      },
    ],
    download: [
      ['cam', 'Caminandes', 'Episode 3', 'series', 1.1, 100, 0, 'Episode match uncertain'],
      ['agent', 'Agent 327', 'Movie', 'movie', 6.1, 7, 0, 'No seeders'],
      ['spring', 'Spring', '4K movie', 'movie', 14.2, 62, 24],
      ['tears', 'Tears of Steel', '4K movie', 'movie', 18.4, 18, 12],
      ['moss', 'Moss', 'Album, Aune', 'music', 0.4, 88, 2],
      ['coffee', 'Coffee Run', 'Movie', 'movie', 4.4, 0, 0],
    ].map(([id, name, note, type, size, progress, speed, problem]) => ({
      id: String(id),
      name: String(name),
      app: 'qbittorrent',
      note: String(note),
      type: type as 'movie',
      size: Number(size) * GB,
      progress: Number(progress),
      speed: Number(speed) * MBIT,
      state: problem ? 'failed' : speed ? 'running' : 'scheduled',
      timeLeft: speed
        ? ((Number(size) * GB * (1 - Number(progress) / 100)) / (Number(speed) * MBIT)) * 1000
        : undefined,
      problem: problem as string | undefined,
    })),
    missing: [
      { id: 'elephants', name: 'Elephants Dream', type: 'movie', reason: 'Only 720p available', app: 'radarr' },
      { id: 'hollow', name: 'Hollow Sun', type: 'music', reason: 'No results', app: 'radarr', cannot: ['accept'] },
      { id: 'hero', name: 'Hero', type: 'movie', reason: 'Wrong language', app: 'radarr', cannot: ['accept'] },
      {
        id: 'laundromat',
        name: 'Cosmos Laundromat',
        type: 'series',
        note: 'Season 3, episode 1',
        reason: 'Not released',
        releasedAt: now + 13 * DAY,
        app: 'sonarr',
      },
    ].map((one) => ({ searchedAt: now - 12 * MINUTE, ...one })) as Items['missing'],
    release: (
      [
        ['laundromat', 'Cosmos Laundromat', 'Episode 2', 'series', 0, 23],
        ['spring', 'Spring', '4K movie', 'movie', 1, 20],
        ['tide', 'Low Tide', 'Album, Vervain', 'music', 2, 0],
        ['tears', 'Tears of Steel', '4K movie', 'movie', 3, 10],
        ['caminandes', 'Caminandes', 'Episode 4', 'series', 4, 9],
        ['fright', 'Sprite Fright', 'Movie', 'movie', 5, 6],
      ] as const
    ).map(([id, name, note, type, day, hour]) => ({
      id,
      name,
      note,
      type,
      app: type === 'series' ? 'sonarr' : 'radarr',
      releasedAt: today + day * DAY + hour * HOUR,
      allDay: hour === 0,
      wanted: id !== 'fright',
    })),
    request: (
      [
        ['bunny', 'Big Buck Bunny', 'movie', 'Sam', 'pending', 6],
        ['wing', 'Wing It!', 'movie', 'Robin', 'pending', 3],
        ['grid', 'Grid', 'music', 'Sam', 'pending', 0.5],
        ['harbor', 'Paper Harbor', 'series', 'Kim', 'approved', 22],
        ['signal', 'Northern Signal', 'movie', 'Kim', 'declined', 40],
      ] as const
    ).map(([id, name, type, user, state, size], i) => ({
      id,
      name,
      type,
      user,
      state,
      size: size * GB,
      app: 'seerr',
      requestedAt: now - (i + 1) * 7 * HOUR,
    })),
    light: (
      [
        ['living', 'Living room', 'Living room', 'sofa', 60],
        ['kitchen', 'Kitchen', 'Kitchen', 'kitchen', 0],
        ['desk', 'Desk', 'Office', 'lamp', 85],
        ['tree', 'Tree', 'Living room', 'tree', -1],
        ['dining', 'Dining', 'Kitchen', 'ceiling', 0],
        ['hall', 'Hall', 'Hall', 'door', 25],
        ['bedroom', 'Bedroom', 'Bedroom', 'bed', 0],
        ['tv', 'TV', 'Living room', 'tv', -2],
      ] as const
    ).map(([id, name, room, icon, level]) => ({
      id,
      name,
      room,
      icon,
      app: 'homeassistant',
      state: 'online',
      on: level > 0 || level === -2,
      level: level < 0 ? undefined : level,
      type: level < 0 ? 'plug' : 'light',
      modes:
        id === 'living' || id === 'desk' ? ['temperature', 'color'] : id === 'kitchen' ? ['temperature'] : undefined,
      temperature: id === 'living' ? 2700 : id === 'kitchen' ? 4000 : undefined,
      color: id === 'desk' ? '#f2b979' : undefined,
    })),
    scene: [
      ['movie', 'Movie night', 'Living room'],
      ['morning', 'Good morning', 'Kitchen'],
      ['dinner', 'Dinner', 'Kitchen'],
      ['off', 'All lights off', undefined],
      ['sleep', 'Good night', 'Bedroom'],
    ].map(([id, name, room]) => ({ id: id!, name: name!, room, app: 'homeassistant', usedAt: now - 20 * HOUR })),
    sensor: (
      [
        ['living-t', 'Living room', 'Living room', 'temperature', 20.8, '°C', 84],
        ['living-h', 'Living room humidity', 'Living room', 'humidity', 47, '%', 84],
        ['bedroom-t', 'Bedroom', 'Bedroom', 'temperature', 18.4, '°C', 71],
        ['bedroom-h', 'Bedroom humidity', 'Bedroom', 'humidity', 52, '%', 71],
        ['garden-t', 'Garden', 'Garden', 'temperature', 6.2, '°C', 52],
        ['rack-t', 'Rack', 'Storage room', 'temperature', 26.4, '°C', undefined],
        ['bath-t', 'Bathroom', 'Bathroom', 'temperature', 21.9, '°C', 66],
        ['bath-h', 'Bathroom humidity', 'Bathroom', 'humidity', 58, '%', 66],
        ['office-air', 'Office air', 'Office', 'air', 690, 'ppm', undefined],
        ['front', 'Front door', 'Hall', 'door', undefined, undefined, 61],
        ['garage', 'Garage door', 'Garage', 'door', undefined, undefined, 14],
        ['leak', 'Dishwasher', 'Kitchen', 'water', undefined, undefined, 92],
        ['smoke', 'Smoke alarm', 'Hall', 'smoke', undefined, undefined, 88],
        ['motion', 'Hall motion', 'Hall', 'motion', undefined, undefined, 18],
      ] as const
    ).map(([id, name, room, type, value, unit, battery]) => ({
      id,
      name,
      room,
      type,
      value,
      unit,
      battery,
      app: 'homeassistant',
      state: 'online',
      active: value === undefined ? id === 'garage' : undefined,
      changedAt: now - 42 * MINUTE,
    })),
    camera: [
      {
        id: 'front',
        name: 'Front door',
        state: 'online',
        recording: true,
        detections: 34,
        detectedAt: now - 4 * MINUTE,
        byType: [
          { type: 'Person', count: 19 },
          { type: 'Car', count: 11 },
          { type: 'Cat', count: 4 },
        ],
      },
      {
        id: 'garden',
        name: 'Garden',
        state: 'online',
        recording: false,
        detections: 19,
        detectedAt: now - 2 * HOUR,
        byType: [
          { type: 'Cat', count: 14 },
          { type: 'Person', count: 5 },
        ],
      },
    ],
    printer: [
      {
        id: 'workshop',
        name: '3D printer',
        state: 'running',
        type: 'threeD',
        job: 'Cable holder',
        progress: 62.4,
        timeLeft: 134 * MINUTE,
        supplies: [{ name: 'PLA, grey', left: 62 }],
      },
      {
        id: 'office',
        name: 'Office printer',
        state: 'scheduled',
        type: 'paper',
        supplies: [
          { name: 'Black', left: 41 },
          { name: 'Yellow', left: 12 },
          { name: 'Cyan', left: 73 },
        ],
      },
    ],
    adblock: [
      {
        id: 'adguard',
        name: 'AdGuard Home',
        app: 'adguard',
        state: 'running',
        queries: 31_482,
        blocked: 5982,
        clients: 23,
        listed: 214_318,
        listsAt: now - 5 * HOUR,
      },
    ],
    device: (
      [
        ['laptop', 'Laptop', 'laptop', 'online', 'private', 'Linux', 'Alex', 'direct', 'Home network', 4, 38, 4.2],
        ['desktop', 'Desktop', 'desktop', 'online', 'private', 'Linux', 'Alex', 'direct', 'Home network', 1, 0.2, 0.1],
        ['phone', 'Phone', 'phone', 'online', 'private', 'Android', 'Alex', 'direct', '5G', 31, 2.4, 0.6],
        ['tablet', 'Tablet', 'tablet', 'online', 'private', 'iPadOS', 'Alex', 'direct', 'Home network', 6, 0.1, 0.1],
        ['tv', 'Living room TV', 'tv', 'online', 'private', 'Android TV', 'Sam', 'direct', 'Home network', 2, 31, 0.4],
        ['nas', 'NAS', 'nas', 'online', 'private', 'DSM', 'Alex', 'direct', 'Home network', 1, 84, 12],
        [
          'sam',
          'Phone of Sam',
          'phone',
          'online',
          'private',
          'iOS',
          'Sam',
          'relayed',
          'Relay in Frankfurt',
          48,
          0.3,
          0,
        ],
        [
          'parents',
          'Pi of the parents',
          'server',
          'offline',
          'private',
          'Raspberry Pi OS',
          'Alex',
          undefined,
          '',
          0,
          0,
          0,
        ],
        ['router', 'Router', 'router', 'online', 'cable', 'OpenWrt', undefined, undefined, '', 1, 1.8, 2.2],
        ['speaker', 'Kitchen speaker', 'smart', 'online', 'wifi', undefined, undefined, undefined, '', 9, 0.3, 0],
        ['console', 'Game console', 'other', 'blocked', 'wifi', undefined, 'Robin', undefined, '', 0, 0, 0],
      ] as const
    ).map(([id, name, type, state, network, os, owner, connection, through, latency, down, up], i) => ({
      id,
      name,
      type,
      state,
      network,
      os,
      owner,
      connection,
      through: through || undefined,
      latency: state === 'online' ? latency : undefined,
      download: down * MBIT,
      upload: up * MBIT,
      lastSeenAt: state === 'online' ? now : now - 3 * HOUR,
      addedAt: id === 'speaker' ? now - 5 * HOUR : now - (200 + i * 9) * DAY,
      signal: network === 'wifi' && state === 'online' ? 72 : undefined,
      apps: network === 'private' ? ['homeassistant', 'paperless'] : undefined,
      queries: 400 + (seedOf(id) % 90) * 41,
      blocked: 60 + (seedOf(id) % 90) * 7,
      ips: [`192.0.2.${20 + i}`],
      hostnames: [id],
    })),
    vpn: [
      {
        id: 'gluetun',
        name: 'Gluetun',
        app: 'qbittorrent',
        state: 'running',
        since: now - 9 * HOUR,
        provider: 'Example VPN',
        server: 'Zurich',
        country: 'Switzerland',
        publicIp: '203.0.113.103',
        port: 60_418,
        latency: 24,
        apps: ['qbittorrent'],
        killSwitch: true,
        servers: [
          { id: 'ch', name: 'Zurich', country: 'Switzerland', latency: 24, load: 19 },
          { id: 'nl', name: 'Amsterdam', country: 'Netherlands', latency: 11, load: 34 },
          { id: 'be', name: 'Brussels', country: 'Belgium', latency: 14, load: 22 },
          { id: 'de', name: 'Frankfurt', country: 'Germany', latency: 17, load: 41 },
        ],
      },
    ],
    route: (
      [
        ['homeassistant', 'public', 'twoFactor', 0.01],
        ['jellyfin', 'public', 'password', 0.2],
        ['immich', 'public', 'password', 0.1],
        ['nextcloud', 'public', 'twoFactor', 3],
        ['vaultwarden', 'public', 'password', 41],
        ['freshrss', 'public', 'none', 66],
        ['paperless', 'private', 'password', 0],
        ['syncthing', 'private', 'password', 0],
        ['n8n', 'private', 'password', 0],
      ] as const
    ).map(([app, reach, protection, days]) => ({
      id: app,
      name: `${app}.example.com`,
      app,
      host: `${app}.example.com`,
      state: 'running',
      reach,
      protection,
      outsideUsedAt: reach === 'public' ? now - days * DAY : undefined,
    })),
    certificate: [
      {
        id: 'printer',
        name: 'printer.home.example',
        hosts: ['printer.home.example'],
        expiresAt: now + 9.4 * DAY,
        issuer: 'Own certificate authority',
        renews: false,
        problem: 'Renewed by hand',
      },
      {
        id: 'public',
        name: '*.example.com',
        hosts: ['*.example.com', 'example.com'],
        expiresAt: now + 61 * DAY,
        issuer: "Let's Encrypt",
        renews: true,
      },
      {
        id: 'inside',
        name: '*.home.example',
        hosts: ['*.home.example'],
        expiresAt: now + 74 * DAY,
        issuer: "Let's Encrypt",
        renews: true,
      },
    ],
    site: (
      [
        ['blog', 'Blog', 142, 7, 48, 2, 3],
        ['recipes', 'Recipes', 86, 3, 61, 0, 12],
        ['trails', 'Trails', 31, 1, 112, 0, 40],
      ] as const
    ).map(([id, name, visitors, online, responseTime, errors, deployed]) => ({
      id,
      name,
      state: 'running',
      hosts: [`${id}.example.com`],
      link: `https://${id}.example.com`,
      visitors,
      online,
      responseTime,
      errors,
      views: visitors * 3,
      requests: visitors * 31,
      version: '3.2.0',
      deployedAt: now - deployed * DAY,
      countries: (
        [
          ['DE', 0.36],
          ['NL', 0.2],
          ['AT', 0.12],
          ['US', 0.1],
          ['CH', 0.08],
          ['GB', 0.05],
          ['BR', 0.04],
          ['JP', 0.03],
        ] as const
      ).map(([code, share]) => ({ code, visitors: Math.round(visitors * share) })),
      pages: [
        { path: '/', title: 'Home', views: Math.round(visitors * 0.9) },
        { path: '/quiet-rack', title: 'A quiet rack', views: Math.round(visitors * 0.6) },
        { path: '/about', views: Math.round(visitors * 0.2) },
      ],
    })),
    post: [
      { id: 'one', name: 'Blog 3.2 is live', network: 'Mastodon', state: 'scheduled', publishAt: now + 20 * HOUR },
      { id: 'two', name: 'Blog 3.2 is live', network: 'Bluesky', state: 'scheduled', publishAt: now + 21 * HOUR },
      { id: 'three', name: 'Wiring a small rack', network: 'Pixelfed', state: 'scheduled', publishAt: now + 4 * DAY },
    ],
    workflow: (
      [
        ['mail', 'Email to documents', 'New attachments to Paperless', 'failed', 40],
        ['release', 'Release post', 'Posts a new version', 'succeeded', 130],
        ['news', 'Morning news', 'Summary at 07:00', 'succeeded', 800],
        ['sync', 'Calendar sync', 'Two calendars', 'running', 1],
        ['old', 'Old export', undefined, 'scheduled', 90_000],
      ] as const
    ).map(([id, name, about, state, ago], i) => ({
      id,
      name,
      about,
      state,
      app: 'n8n',
      enabled: id !== 'old',
      lastAt: now - ago * MINUTE,
      total: 400 + i * 90,
      problem: state === 'failed' ? 'Sign-in expired' : undefined,
      runs: Array.from({ length: 28 }, (_, n) => ({
        at: now - (n + 1) * HOUR,
        took: 2000,
        result: (state === 'failed' && n < 1) || (i === 1 && n === 9) ? ('failed' as const) : ('succeeded' as const),
      })),
    })),
    agent: [
      { id: 'a', name: 'Add dark mode to the wiki', project: 'wiki', state: 'running', startedAt: now - 4 * MINUTE },
      { id: 'b', name: 'Fix sign-in on the blog', project: 'blog', state: 'running', startedAt: now - 12 * MINUTE },
      {
        id: 'c',
        name: 'Expand the photo volume',
        project: 'homelab',
        state: 'pending',
        question: 'Expand to 400 GB or 500 GB?',
        changedAt: now - HOUR,
      },
      { id: 'd', name: 'Release 3.3', project: 'blog', state: 'succeeded', changedAt: now - 3 * HOUR },
    ],
    syncFolder: [
      {
        id: 'photos',
        name: 'Photos',
        app: 'syncthing',
        state: 'syncing',
        size: 212 * GB,
        items: 48_211,
        left: 1.8 * GB,
        devices: 3,
        syncedAt: now - HOUR,
      },
      {
        id: 'documents',
        name: 'Documents',
        app: 'syncthing',
        state: 'synced',
        size: 8.4 * GB,
        items: 9120,
        devices: 4,
        syncedAt: now - 9 * MINUTE,
      },
      {
        id: 'notes',
        name: 'Notes',
        app: 'syncthing',
        state: 'outOfSync',
        size: 0.1 * GB,
        items: 812,
        devices: 2,
        problem: '3 files in conflict',
      },
    ],
    quota: [
      { id: 'maps', name: 'Map tiles', plan: 'Hobby', used: 93, period: 7 * DAY, resetsAt: now + 2.2 * DAY },
      { id: 'storage', name: 'Object storage', plan: '100 GB', used: 58, period: 30 * DAY, resetsAt: now + 11 * DAY },
      {
        id: 'mail',
        name: 'Mail relay',
        plan: 'Free, 3,000 messages',
        used: 41,
        period: 30 * DAY,
        resetsAt: now + 11 * DAY,
      },
    ],
    folder: [{ id: 'downloads', name: 'Downloads', type: 'downloads', size: 96 * GB, volume: 'house-media' }],
  };
}

const long = 'A very long name that somebody gave to this thing because nobody stopped them in time';
function many(now: number): Items {
  const items = full(now) as Record<string, Entry[]>;
  for (const [kind, list] of Object.entries(items)) {
    if (kind === 'folder' || kind === 'adblock') continue;
    const goal = kind === 'vpn' ? 3 : kind === 'printer' ? 12 : kind === 'camera' ? 30 : 200;
    items[kind] = Array.from({ length: goal }, (_, i) => {
      const from = list[i % list.length]!;
      const word = i % 7 === 2 ? `${long} ${i}` : i < list.length ? from.name : `${from.name} ${i}`;
      return {
        ...from,
        id: i < list.length ? from.id : `${from.id}-${i}`,
        name: word,
        ...(kind === 'stream' && i % 3 === 1 && { app: 'navidrome' }),
        ...(kind === 'download' && i % 4 === 1 && { app: 'sonarr' }),
        ...(kind === 'light' && { room: i % 11 === 3 ? undefined : `Room ${1 + (i % 17)}`, on: i % 3 === 0 }),
        ...(kind === 'sensor' && i % 9 === 4 && { state: 'offline' }),
        ...(kind === 'route' && { app: undefined, host: `service-${i}.example.com` }),
        ...(kind === 'site' && i % 13 === 4 && { state: 'down' }),
      };
    });
  }
  return items as Items;
}
function bareOnes(now: number): Items {
  return {
    stream: [{ id: 'one', name: 'Untitled' }],
    download: [{ id: 'one', name: 'file.iso', state: 'running', progress: 3 }],
    missing: [{ id: 'one', name: 'Hero', type: 'movie' }],
    release: [{ id: 'one', name: 'Spring', type: 'movie', releasedAt: now + 3 * DAY }],
    request: [{ id: 'one', name: 'Grid', state: 'pending' }],
    light: [{ id: 'one', name: 'Lamp', state: 'offline', on: true }],
    scene: [{ id: 'one', name: 'Relax' }],
    sensor: [{ id: 'one', name: 'Sensor', type: 'door', state: 'online', active: false }],
    camera: [{ id: 'one', name: 'Camera', state: 'offline' }],
    printer: [{ id: 'one', name: 'Printer', type: 'threeD', state: 'failed', problem: 'Nozzle is clogged' }],
    adblock: [{ id: 'one', name: 'DNS', state: 'down', queries: 0, blocked: 0 }],
    device: [{ id: 'one', name: 'Phone', state: 'online' }],
    vpn: [{ id: 'one', name: 'Tunnel', state: 'down', since: now - 3 * HOUR, problem: 'Startup check failed' }],
    route: [{ id: 'one', name: 'wiki.example.com', host: 'wiki.example.com', state: 'running', reach: 'public' }],
    certificate: [{ id: 'one', name: 'home.example', hosts: ['home.example'], expiresAt: now - 2 * DAY }],
    site: [{ id: 'one', name: 'Blog' }],
    post: [
      {
        id: 'one',
        name: 'Hello',
        network: 'Mastodon',
        state: 'failed',
        publishAt: now - HOUR,
        problem: 'Sign-in expired',
      },
    ],
    workflow: [{ id: 'one', name: 'Backup mail', state: 'succeeded', enabled: true }],
    agent: [{ id: 'one', name: 'Tidy up', state: 'succeeded' }],
    syncFolder: [{ id: 'one', name: 'Notes', state: 'synced' }],
    quota: [{ id: 'one', name: 'Mail relay', used: 12 }],
  };
}

const sizes = { '-': '1x1', '=': '2x1', '+': '2x2' } as const;
const pageOf = (id: string, name: string, icon: string, kinds: string): Board => ({
  id,
  name,
  icon,
  auto: false,
  widgets: kinds
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((word, i) => {
      const [, kind, marks, source] = /^([a-z]+)([-=+]+)(?:@([\w-]+))?$/.exec(word)!;
      return [...marks!].map((mark, n) => ({
        id: `${id}-${kind}-${i}-${n}`,
        kind: kind!,
        size: sizes[mark as '-'],
        ...(source && { source }),
      }));
    }),
});
const pages = (one: boolean) => {
  const pick = (id: string) => (one ? '@one' : `@${id}`);
  return [
    pageOf('watch', 'Media', 'play', 'vpn-= queue-=+ streams-=+ requests-= missing-=+ coming-=+ room-= synced-=+'),
    pageOf(
      'rooms',
      'Rooms',
      'lamp',
      `lights=+ lamp-${pick('living')} lamp-${pick('desk')} lamp-${pick('kitchen')} lamp-${pick('tv')} scenes=+ climate=+ sensor-=${pick('living-t')} sensor-=${pick('garage')} doors-=+ batteries-= cameras-= printer-=${pick('workshop')} printer-=${pick('office')}`,
    ),
    pageOf('net', 'Network', 'network', 'dns-=+ tailnet-=+ devices-=+ certificates-=+'),
    pageOf('web', 'Sites', 'globe', `visitors-=+ site-=${pick('blog')} sites+ countries= pages= public-=+ posts-=+`),
    pageOf(
      'work',
      'Work',
      'flow',
      `automations-=+ agents-=+ stat-=@immich-1 stats=+ appstats=+@immich quota-=${pick('maps')} quotas=`,
    ),
  ];
};

export function fillHouse(home: Home, name: string, now: number) {
  if (!isHouse(name)) return;
  const own =
    name === 'house' ? full(now) : name === 'house-many' ? many(now) : name === 'house-one' ? bareOnes(now) : {};
  for (const kind of houseKinds) delete home.items[kind];
  if (name === 'house-none') home.items.route = [];
  Object.assign(home.items, own);
  if (name === 'house-none') {
    delete home.items.stat;
    delete home.items.quota;
  }
  if (own.folder)
    (home.items.volume ??= []).push({
      id: 'house-media',
      name: 'Media',
      state: 'healthy',
      used: 820 * GB,
      size: 1008 * GB,
    });
  home.issues = [];
  home.boards = pages(name === 'house-one');
}

const rhythm = (hour: number) =>
  0.3 + 1.5 * Math.exp(-(((hour - 20) / 4) ** 2)) + 0.8 * Math.exp(-(((hour - 10) / 4) ** 2));
const fields: ReadonlySet<string> = new Set([
  'queries',
  'blocked',
  'visitors',
  'errors',
  'detections',
  'total',
  'requests',
]);
export function houseSum(field: string, item: Entry | undefined, time: number, by: string): number | null | undefined {
  if (!fields.has(field)) return undefined;
  const value = Number(item?.[field] ?? 0);
  const seed = seedOf(`${item?.id}`);
  if (by === 'day') return Math.round(value * (0.7 + noise(time / DAY, seed) * 0.6));
  const hour = (time / HOUR + 1) % 24;
  const sway = field === 'blocked' ? 0.75 + noise(hour * 0.7, 31) * 0.5 : 0.8 + noise(hour * 1.3, 9) * 0.4;
  const sum = ((field === 'total' ? 42 : value) / 24) * rhythm(hour) * sway;
  return field === 'errors' ? (hour > 7 && hour < 8 ? value : 0) : Math.round(sum);
}

export const houseTrend = (kind: string, id: string, field: string, base: number, time: number) => {
  if (!(kind === 'sensor' && field === 'value') && kind !== 'stat') return undefined;
  const hours = time / HOUR;
  const swing = kind === 'stat' ? 0.01 : 0.09;
  const grown = kind === 'stat' ? 1 - ((Date.now() - time) / DAY) * 0.004 : 1;
  return (
    base *
    grown *
    (1 + swing * (noise(hours * 0.3, seedOf(id)) - 0.5) + swing * 0.3 * (noise(hours, seedOf(id) + 1) - 0.5))
  );
};

type Change = (next: object | null) => void;
const press: Record<string, (kind: string, item: Entry, input: any) => object | null | undefined> = {
  pause: (kind) =>
    kind === 'syncFolder' ? { state: 'synced' } : kind === 'printer' ? { state: 'scheduled' } : { state: 'stopped' },
  resume: () => ({ state: 'running', pausedUntil: undefined }),
  accept: () => null,
  replace: () => null,
  skip: (kind) => (kind === 'release' ? { wanted: false } : null),
  want: () => ({ wanted: true }),
  search: () => ({ searchedAt: Date.now() }),
  approve: () => ({ state: 'approved' }),
  decline: () => ({ state: 'declined' }),
  set: (_, item, input) => ({
    ...input,
    ...(input.on === true && item.level === 0 && input.level === undefined && { level: 70 }),
    ...(input.color && { temperature: undefined }),
    ...(input.temperature && { color: undefined }),
  }),
  record: () => ({ recording: true }),
  stopRecord: () => ({ recording: false }),
  cancel: () => ({ state: 'scheduled', job: undefined, progress: undefined, timeLeft: undefined }),
  change: (_, item, input) => {
    const servers = item.servers as { id: string; name: string; country: string; latency: number }[];
    const at = servers.findIndex(({ name }) => name === item.server);
    const next = servers.find(({ id }) => id === input.server) ?? servers[(at + 1) % servers.length]!;
    return { server: next.name, country: next.country, latency: next.latency, since: Date.now() };
  },
  refresh: () => ({ listsAt: Date.now() }),
  allowDomain: () => undefined,
  blockDomain: () => undefined,
  block: () => ({ state: 'blocked' }),
  unblock: () => ({ state: 'online' }),
  setApps: (_, __, input) => ({ apps: input.apps }),
  makePrivate: () => ({ reach: 'private' }),
  renew: () => ({ expiresAt: Date.now() + 90 * DAY, problem: undefined }),
  sync: () => ({ state: 'synced', problem: undefined, syncedAt: Date.now() }),
  answer: () => ({ state: 'running', question: undefined, startedAt: Date.now() }),
  publish: () => ({ state: 'succeeded', publishAt: Date.now() }),
  remove: () => null,
  restart: () => ({ state: 'running', problem: undefined, since: Date.now() }),
  run: (kind) =>
    kind === 'workflow' ? { state: 'succeeded', problem: undefined, lastAt: Date.now() } : { usedAt: Date.now() },
  enable: () => ({ enabled: true }),
  disable: () => ({ enabled: false }),
  stop: (kind) => (kind === 'stream' ? null : { state: kind === 'agent' ? 'failed' : 'stopped' }),
};
const own: ReadonlySet<string> = new Set(houseKinds);
export const houseEffect = (kind: string, action: string, item: Entry, input: unknown, change: Change) => {
  const effect = own.has(kind) ? press[action] : undefined;
  return (
    effect &&
    (() => {
      const next = effect(kind, item, input ?? {});
      if (next !== undefined) change(next);
    })
  );
};
export const houseMoves: [kind: string, fields: string[], every: number][] = [
  ['device', ['download', 'upload', 'latency'], 2],
  ['stream', ['bandwidth'], 2],
  ['sensor', ['value'], 6],
  ['site', ['online', 'responseTime'], 3],
  ['vpn', ['latency'], 3],
];
export const domains = [
  ['telemetry.example', 1920, true],
  ['ads.example.net', 1511, true],
  ['metrics.example.org', 1007, true],
  ['updates.example.com', 2581, false],
  ['time.example.org', 1794, false],
  ['photos.example.com', 1385, false],
].map(([domain, queries, blocked]) => ({ domain, queries, blocked }));
export const clients = [
  { name: 'Kitchen speaker', ip: '192.0.2.29', queries: 1097 },
  { name: '192.0.2.31', ip: '192.0.2.31', queries: 312 },
];
export const clientQuestion = {
  id: 'clients',
  what: 'Devices that ask most',
  on: 'adblock',
  list: true,
  output: { name: { type: 'text' }, ip: { type: 'text' }, queries: { type: 'count' } },
};
export const houseQuestion = {
  id: 'domains',
  what: 'Most requested domains',
  on: 'adblock',
  list: true,
  output: { domain: { type: 'text' }, queries: { type: 'count' }, blocked: { type: 'flag' } },
};
