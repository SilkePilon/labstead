import { talk } from '@labstead/kit/test';

const at = (time: number) => ({ $date: time });
const GIB = 1024 ** 3;
const property = (parsed: number | null) => ({ parsed });
const healthy = { read_errors: 0, write_errors: 0, checksum_errors: 0 };

const leaf = (disk: string, more: object = {}) => ({
  name: disk,
  type: 'DISK',
  status: 'ONLINE',
  disk,
  stats: healthy,
  children: [],
  ...more,
});
export const pool = (more: object = {}, leaves = ['sda', 'sdb', 'sdd'].map((name) => leaf(name))) => ({
  id: 1,
  name: 'tank',
  status: 'ONLINE',
  healthy: true,
  status_detail: null,
  size: 30 * GIB,
  allocated: 3 * GIB,
  scan: {
    function: 'SCRUB',
    state: 'FINISHED',
    start_time: at(1_798_700_000_000),
    end_time: at(1_798_700_600_000),
    percentage: 100,
    errors: 0,
  },
  topology: {
    data: [{ name: 'raidz1-0', type: 'RAIDZ1', status: 'ONLINE', stats: healthy, children: leaves }],
    log: [],
    cache: [],
    spare: [],
    special: [],
    dedup: [],
  },
  ...more,
});
export const faulted = leaf('sdb', {
  status: 'FAULTED',
  stats: { read_errors: 3, write_errors: 1, checksum_errors: 0 },
});
export { leaf };

const disk = (number: number, name: string) => ({
  identifier: `{serial}DISK${number}`,
  name,
  serial: `DISK${number}`,
  size: 10 * GIB,
  model: 'Example_Disk',
  type: 'HDD',
  bus: 'ATA',
  pool: 'tank',
});
const dataset = (id: string, used: number, more: object = {}) => ({
  id,
  name: id,
  pool: 'tank',
  type: 'FILESYSTEM',
  mountpoint: `/mnt/${id}`,
  used: property(used),
  available: property(16 * GIB),
  quota: property(null),
  refquota: property(null),
  ...more,
});
const datasets = [
  dataset('tank', 4 * GIB),
  dataset('tank/media', 3 * GIB),
  dataset('tank/documents', 1 * GIB, { quota: property(2 * GIB) }),
  dataset('tank/ix-apps', 1 * GIB),
];
export const app = (more: object = {}) => ({
  id: 'jellyfin',
  name: 'jellyfin',
  state: 'RUNNING',
  upgrade_available: false,
  image_updates_available: false,
  latest_version: null,
  custom_app: false,
  human_version: '12.3.0_1.4.2',
  version: '1.4.2',
  metadata: { name: 'jellyfin', title: 'Jellyfin', description: 'Media server', app_version: '12.3.0' },
  active_workloads: {
    used_ports: [
      {
        container_port: 8096,
        protocol: 'tcp',
        host_ports: [
          { host_port: 30013, host_ip: '0.0.0.0' },
          { host_port: 30013, host_ip: '::' },
        ],
      },
    ],
    container_details: [
      { id: 'abc', service_name: 'jellyfin', image: 'docker.io/jellyfin/jellyfin:12.3.0', state: 'running' },
    ],
  },
  portals: { 'Web UI': 'http://0.0.0.0:30013/' },
  ...more,
});
const job = (id: number, more: object = {}) => ({
  id,
  method: 'app.stop',
  arguments: [],
  state: 'SUCCESS',
  error: null,
  progress: { percent: 100, description: '' },
  time_started: at(1_798_700_000_000),
  time_finished: at(1_798_700_003_000),
  ...more,
});

export const usual: Record<string, unknown> = {
  'auth.login_ex': { response_type: 'SUCCESS' },
  'core.subscribe': 'id',
  'system.info': {
    version: '25.10.10',
    hostname: 'nas',
    physmem: 32 * GIB,
    model: 'Intel N100',
    cores: 4,
    loadavg: [0.5, 0.4, 0.3],
    system_product: 'Mini Server',
    system_manufacturer: 'Example',
    boottime: at(1_798_000_000_000),
  },
  'system.global.id': '00000000-0000-4000-8000-000000000001',
  'system.reboot.info': { boot_id: 'x', reboot_required_reasons: [] },
  'interface.query': [
    {
      name: 'enp1s0',
      type: 'PHYSICAL',
      state: {
        link_address: '02:00:00:00:00:10',
        permanent_link_address: '02:00:00:00:00:10',
        aliases: [
          { type: 'INET', address: '192.0.2.10' },
          { type: 'INET6', address: 'fe80::1' },
        ],
      },
    },
  ],
  'pool.query': [pool()],
  'pool.dataset.query': (_: unknown, { extra }: { extra: { retrieve_children: boolean } }) =>
    extra.retrieve_children ? datasets : datasets.slice(0, 1),
  'disk.query': [disk(1, 'sda'), disk(2, 'sdb'), disk(3, 'sdd'), { ...disk(0, 'sdc'), bus: 'USB', pool: null }],
  'disk.temperatures': { sda: 34, sdb: 35, sdd: null, sdc: null },
  'sharing.smb.query': [{ path: '/mnt/tank/media' }],
  'sharing.nfs.query': [],
  'app.query': [app()],
  'vm.query': [
    {
      id: 1,
      name: 'desktop',
      description: '',
      vcpus: 1,
      cores: 2,
      threads: 1,
      memory: 2048,
      autostart: false,
      uuid: '00000000-0000-4000-8000-000000000002',
      devices: [{ attributes: { dtype: 'NIC', mac: '02:00:00:00:00:AA' } }],
      status: { state: 'STOPPED' },
    },
  ],
  'pool.scrub.query': [
    { id: 1, pool_name: 'tank', enabled: true, schedule: { minute: '00', hour: '00', dom: '*', month: '*', dow: '7' } },
  ],
  'cronjob.query': [
    {
      id: 1,
      enabled: true,
      command: 'true',
      description: 'Nightly cleanup',
      schedule: { minute: '0', hour: '4', dom: '*', month: '*', dow: '*' },
    },
  ],
  'core.get_jobs': [job(7)],
  'alert.list': [],
  'update.status': { code: 'NORMAL', status: { new_version: null }, error: null },
};

export const refused = (reason: string, errname = 'EFAULT', code = -32001) => ({
  refused: { code, message: 'Method call error', data: { errname, reason } },
});
export { job };

export function nas(more: Record<string, unknown> = {}) {
  const answers = { ...usual, ...more };
  const calls: [method: string, ...params: unknown[]][] = [];
  const server = talk((text) => {
    const { id, method, params } = JSON.parse(text) as { id: number; method: string; params: unknown[] };
    calls.push([method, ...params]);
    const found = answers[method];
    const result = typeof found === 'function' ? found(...params) : found;
    const error = result?.refused ?? (method in answers ? undefined : refused('', '', -32601).refused);
    return [JSON.stringify({ jsonrpc: '2.0', id, ...(error ? { error } : { result: result ?? null }) })];
  });
  return { answers: { 'GET /api/current': server }, calls };
}
