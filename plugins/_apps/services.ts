import { type ImageName, readImage } from './image.ts';
import services from './services.json' with { type: 'json' };

export interface Service {
  name: string;
  group: string;
  images: string[];
  port?: number;
  logo?: string;
}
export type Role = 'database' | 'cache' | 'search' | 'queue' | 'vpn' | 'tool' | 'watcher' | 'job';
export interface Helper {
  name: string;
  role: Role;
}

const byRepo = new Map((services as Service[]).flatMap((service) => service.images.map((repo) => [repo, service])));
const byBase = new Map<string, Service | null>();
for (const [repo, service] of byRepo) {
  const base = repo.split('/').at(-1)!;
  const known = byBase.get(base);
  byBase.set(base, known === undefined || known === service ? service : null);
}

const vague = new Set([
  'server',
  'app',
  'web',
  'api',
  'core',
  'manager',
  'latest',
  'frontend',
  'backend',
  'worker',
  'studio',
]);
const repackers = new Set([
  'linuxserver',
  'hotio',
  'bitnami',
  'binhex',
  'jlesage',
  'home-operations',
  'onedr0p',
  'imagegenius',
]);

const serviceIn = ({ repo, base, owner }: ImageName): Service | undefined => {
  const exact = byRepo.get(repo);
  if (exact || vague.has(base)) return exact;
  const plain = repackers.has(owner) ? base.replace(/^arch-/, '') : base;
  return byBase.get(plain) ?? undefined;
};

export const findService = (image: string) => serviceIn(readImage(image));

const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
const byName = new Map<string, Service>();
for (const service of services as Service[])
  for (const name of [service.name, service.logo ?? '', ...service.images.map((repo) => repo.split('/').at(-1)!)])
    if (name && !vague.has(name) && !byName.has(letters(name))) byName.set(letters(name), service);
export const serviceNamed = (name: string) => byName.get(letters(name));

const categories: Record<string, string> = { Other: '', Cluster: 'Containers', Code: 'Development' };
export const categoryOf = (service: Service | undefined) =>
  service ? (categories[service.group] ?? service.group) : undefined;

export const properName = (name: string, service: Service | undefined) =>
  service && serviceNamed(name) === service ? service.name : name;

export function logoOf(image: string | undefined, name: string): string | undefined {
  const service = (image && findService(image)) || serviceNamed(name);
  if (service) return service.logo;
  const plain = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-');
  return vague.has(plain) || !/^[a-z][a-z0-9-]{2,39}$/.test(plain) ? undefined : plain;
}

const helpers: [RegExp, string, Role][] = [
  [/(^|\/)(postgres|postgresql|postgis|pgvector|timescaledb(-ha)?|postgres-.+|pgvecto-rs)$/, 'PostgreSQL', 'database'],
  [/(^|\/)mariadb(-.+)?$/, 'MariaDB', 'database'],
  [/(^|\/)(mysql|mysql-server|percona|percona-server)$/, 'MySQL', 'database'],
  [/(^|\/)(mongo|mongodb|mongodb-community-server)$/, 'MongoDB', 'database'],
  [
    /(^|\/)(couchdb|cassandra|scylla|cockroach|surrealdb|arangodb|neo4j|rethinkdb|clickhouse-server|clickhouse)$/,
    'Database',
    'database',
  ],
  [/(^|\/)influxdb$/, 'InfluxDB', 'database'],
  [/(^|\/)(pgbouncer|pgbouncer-.+)$/, 'PgBouncer', 'database'],
  [/(^|\/)(redis|redis-stack(-server)?|redis-alpine)$/, 'Redis', 'cache'],
  [/(^|\/)valkey(-.+)?$/, 'Valkey', 'cache'],
  [/(^|\/)(dragonfly|keydb|garnet|memcached)$/, 'Cache', 'cache'],
  [/(^|\/)(elasticsearch|opensearch|archivist-es)$/, 'Search engine', 'search'],
  [/(^|\/)(meilisearch|typesense|solr|manticore|sonic)$/, 'Search engine', 'search'],
  [/(^|\/)(rabbitmq|nats|kafka|zookeeper|nsqd?|activemq.*)$/, 'Message queue', 'queue'],
  [/(^|\/)gluetun$/, 'Gluetun', 'vpn'],
  [/(^|\/)(openvpn-client|protonwire|nordlynx|nordvpn|wireguard-client)$/, 'VPN', 'vpn'],
  [/(^|\/)tailscale$/, 'Tailscale', 'vpn'],
  [/(^|\/)(socket-proxy|docker-socket-proxy|dockerproxy)$/, 'Socket proxy', 'tool'],
  [/(^|\/)(tika|apache-tika|gotenberg|unoserver|libreoffice.*)$/, 'Document converter', 'tool'],
  [
    /(^|\/)(chrome|browserless|chromium|alpine-chrome|headless-shell|sockpuppetbrowser|playwright|selenium.*|standalone-chrome.*)$/,
    'Browser',
    'tool',
  ],
  [/(^|\/)(clamav|clamav-.+)$/, 'ClamAV', 'tool'],
  [
    /(^|\/)(geoipupdate|guacd|collabora|code|documentserver|imaginary|libretranslate|app-proxy|whisper.*|piper.*|openwakeword.*)$/,
    'Helper',
    'tool',
  ],
  [/(^|\/)(autoheal|docker-autoheal)$/, 'Autoheal', 'watcher'],
  [/(^|[/-])exporter$|-exporter$|(^|\/)(cadvisor|promtail|alloy|vector|fluent-bit)$/, 'Exporter', 'watcher'],
  [/(^|\/)(docker-volume-backup|postgres-backup-.*|prodrigestivill.*|pg_back.*|mysql-backup)$/, 'Backup', 'job'],
  [/(^|\/)(ofelia|supercronic|chadburn|mc|aws-cli|createbuckets|wait-for-it|dockerize)$/, 'Helper', 'job'],
];
const plainBases = /^(alpine|busybox|debian|ubuntu|bash|curl)$/;

const standalone = new Set(['cadvisor', 'node-exporter', 'tailscale', 'gluetun', 'influxdb', 'documentserver', 'code']);

export function findHelper(image: string): Helper | undefined {
  const { repo, base } = readImage(image);
  if (plainBases.test(base)) return { name: 'Helper', role: 'job' };
  const found = helpers.find(([pattern]) => pattern.test(repo));
  return found && { name: found[1], role: found[2] };
}

export const isStandalone = (image: string) => standalone.has(readImage(image).base);

const generic =
  /^(nginx|httpd|caddy|php|node|python|ruby|golang|openjdk|eclipse-temurin|tomcat|alpine|busybox|debian|ubuntu|nginx-unprivileged|static-web-server)$/;
export const isGeneric = (image: string) =>
  generic.test(readImage(image).base) || findHelper(image)?.role === 'database';

const shared = new Set([
  '',
  'library',
  ...repackers,
  'prom',
  'grafana',
  'docker',
  'nginxinc',
  'lscr',
  'apache',
  'google',
  'louislam',
]);
export const makerOf = (image: string) => {
  const { owner } = readImage(image);
  return shared.has(owner) ? undefined : owner;
};
