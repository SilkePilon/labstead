import { database, definePlugin, issue, job, rows, stat, text } from '@labstead/sdk';
import { many } from '../_media/api.ts';
import { collectBuckets, collectQueries, collectTasks, readBuckets, readHealth } from './src/collect.ts';

export default definePlugin({
  id: 'influxdb',
  name: 'InfluxDB',
  what: 'Buckets, tasks and own queries',
  about: 'Shows the buckets of InfluxDB 2 with their size, tasks that fail, and the result of own queries.',
  group: 'Databases',
  popular: 52,
  logo: 'influxdb',
  provides: { database, job, stat, issue },
  finds: {
    images: ['influxdb', 'library/influxdb', 'influxdata/influxdb', 'bitnami/influxdb'],
    charts: ['influxdb2', 'influxdb'],
    port: 8086,
    probe: { path: '/health', contains: '"influxdb"' },
    unlock: [{ field: 'token', env: 'DOCKER_INFLUXDB_INIT_ADMIN_TOKEN' }],
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8086' },
      token: { type: 'secret', label: 'API token' },
    },
    headers: { Authorization: 'Token {token}' },
    guide: {
      get: 'Create API token',
      steps: [
        'Open *Load Data*, then *API Tokens*',
        'Select *Generate API Token*, then *Custom API Token*',
        'Choose *Read* for *Buckets* and *Tasks*, select *Generate* and copy it',
      ],
      access: 'Read only',
      docs: 'https://docs.influxdata.com/influxdb/v2/admin/tokens/create-token/',
    },
    test: async (lab) => {
      const { version = '' } = (await readHealth(lab)) ?? {};
      if (/^v?[13]\./.test(version)) throw new Error('This is not InfluxDB 2. Other versions do not work');
      const buckets = await readBuckets(lab);
      return { ...(version && { version: version.replace(/^v/, '') }), about: many(buckets.length, 'bucket') };
    },
  },
  settings: {
    queries: rows(
      {
        name: text({ example: 'Solar power' }),
        query: text({ example: 'from(bucket: "sensors") |> range(start: -5m) |> last()' }),
        unit: text({ optional: true, example: 'W' }),
      },
      { optional: true, label: 'Own queries', what: 'In Flux. The last value is shown' },
    ),
  },
  collect: {
    buckets: { every: '5m', gives: ['database'], run: collectBuckets },
    tasks: { every: '1m', gives: ['job'], run: collectTasks },
    queries: { every: '1m', gives: ['stat', 'issue'], run: collectQueries },
  },
});
