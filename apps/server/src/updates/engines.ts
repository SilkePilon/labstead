import { type ImageRef, nameOf } from './registry/ref.ts';

export interface Engine {
  id: string;
  name: string;
  move: 'copy' | 'upgrades' | 'reads' | 'steps';
  part?: 1 | 2;
  docs: string;
}

const engines: [names: RegExp, engine: Engine][] = [
  [
    /^(postgres(ql)?|pgvector|postgis|timescaledb(-ha)?|pgvecto-rs|vchord-postgres|paradedb|pgautoupgrade)$/,
    { id: 'postgres', name: 'Postgres', move: 'copy', docs: 'https://www.postgresql.org/docs/current/upgrading.html' },
  ],
  [
    /^mariadb$/,
    { id: 'mariadb', name: 'MariaDB', move: 'upgrades', part: 2, docs: 'https://mariadb.com/kb/en/upgrading/' },
  ],
  [
    /^(mysql|mysql-server|percona(-server)?)$/,
    {
      id: 'mysql',
      name: 'MySQL',
      move: 'upgrades',
      part: 2,
      docs: 'https://dev.mysql.com/doc/refman/8.4/en/downgrading.html',
    },
  ],
  [
    /^(mongo(db)?|mongodb-community-server|percona-server-mongodb)$/,
    { id: 'mongo', name: 'MongoDB', move: 'steps', docs: 'https://www.mongodb.com/docs/manual/release-notes/' },
  ],
  [
    /^(redis|redis-stack(-server)?)$/,
    {
      id: 'redis',
      name: 'Redis',
      move: 'reads',
      docs: 'https://redis.io/docs/latest/operate/oss_and_stack/install/upgrade/',
    },
  ],
  [/^valkey$/, { id: 'valkey', name: 'Valkey', move: 'reads', docs: 'https://valkey.io/topics/migration/' }],
  [
    /^elasticsearch(-oss)?$/,
    {
      id: 'elasticsearch',
      name: 'Elasticsearch',
      move: 'steps',
      docs: 'https://www.elastic.co/docs/deploy-manage/upgrade',
    },
  ],
  [
    /^opensearch$/,
    {
      id: 'opensearch',
      name: 'OpenSearch',
      move: 'upgrades',
      docs: 'https://docs.opensearch.org/latest/migrate-or-upgrade/',
    },
  ],
  [/^influxdb$/, { id: 'influxdb', name: 'InfluxDB', move: 'copy', docs: 'https://docs.influxdata.com/' }],
  [
    /^(clickhouse(-server)?)$/,
    { id: 'clickhouse', name: 'ClickHouse', move: 'reads', docs: 'https://clickhouse.com/docs/operations/update' },
  ],
];
const names: Record<string, string> = {
  memcached: 'Memcached',
  rabbitmq: 'RabbitMQ',
  nginx: 'Nginx',
  meilisearch: 'Meilisearch',
  typesense: 'Typesense',
  gotenberg: 'Gotenberg',
  tika: 'Tika',
  chrome: 'Chrome',
  gluetun: 'Gluetun',
  'eclipse-mosquitto': 'Mosquitto',
};
const plumbing = new Set([
  'memcached',
  'rabbitmq',
  'meilisearch',
  'typesense',
  'gotenberg',
  'tika',
  'chrome',
  'busybox',
  'socat',
]);

const isEngineImage = ({ path }: ImageRef) => path === 'immich-app/postgres' || path === 'pgautoupgrade/pgautoupgrade';
export const engineOf = (ref: ImageRef): Engine | undefined => {
  const name = isEngineImage(ref) ? 'postgres' : nameOf(ref);
  return engines.find(([test]) => test.test(name))?.[1];
};
export const isSupport = (ref: ImageRef) => Boolean(engineOf(ref)) || plumbing.has(nameOf(ref));
export const titleOf = (ref: ImageRef) => {
  const name = nameOf(ref);
  return (
    engineOf(ref)?.name ??
    names[name] ??
    name
      .split(/[-_]/)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ')
  );
};
