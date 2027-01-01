import { database, definePlugin } from '@labstead/sdk';
import { collector, placeOf } from '../_database/server.ts';
import { Postgres } from './src/client.ts';
import { readNow, readSizes, versionOf } from './src/read.ts';

const PORT = 5432;
const engine = 'PostgreSQL';
const collect = collector({
  ...{ engine, logo: 'postgresql', now: readNow, sizes: readSizes },
  open: (lab) => Postgres.open(lab, placeOf(lab.config.address, PORT)),
});

export default definePlugin({
  id: 'postgres',
  name: 'PostgreSQL',
  what: 'Connections, size and slow queries',
  about: 'Shows connections, size, slow and blocked queries, replication and vacuum of a PostgreSQL server.',
  group: 'Databases',
  logo: 'postgresql',
  popular: 60,
  provides: { database },
  reach: [`{address}:${PORT}`],
  finds: {
    images: [
      'postgres',
      'bitnami/postgresql',
      'timescale/timescaledb',
      'timescale/timescaledb-ha',
      'pgvector/pgvector',
      'postgis/postgis',
      'tensorchord/pgvecto-rs',
      'ghcr.io/immich-app/postgres',
      'ghcr.io/cloudnative-pg/postgresql',
      'supabase/postgres',
    ],
    charts: ['postgresql'],
    port: PORT,
    unlock: [
      { field: 'user', env: 'POSTGRES_USER' },
      { field: 'user', value: 'postgres' },
      { field: 'password', env: 'POSTGRES_PASSWORD' },
      { field: 'password', env: 'POSTGRESQL_PASSWORD' },
    ],
  },
  connect: {
    via: 'none',
    fields: {
      address: { type: 'address', label: 'Address', example: '192.0.2.10:5432' },
      user: { type: 'text', label: 'User', default: 'labstead' },
      password: { type: 'secret', label: 'Password' },
      database: {
        type: 'text',
        label: 'Database',
        optional: true,
        what: 'The one to sign in to. postgres when left out',
      },
    },
    guide: {
      get: 'Create user',
      steps: ['Open *psql* as the administrator of the server', 'Run the two lines below with an own password'],
      commands: [
        {
          label: 'Create user',
          text: "CREATE ROLE labstead LOGIN PASSWORD 'choose-a-password';\nGRANT pg_monitor TO labstead;",
        },
      ],
      access: 'Statistics of the server, no content of tables',
      docs: 'https://www.postgresql.org/docs/current/predefined-roles.html',
    },
    test: async (lab) => {
      const client = await Postgres.open(lab, placeOf(lab.config.address, PORT));
      try {
        const [row] = await client.query("select current_setting('server_version') as version");
        return { version: versionOf(row?.version) };
      } finally {
        client.close();
      }
    },
  },
  collect,
});
