import { reply } from '@labstead/kit/test';

type Values = Record<string, unknown>;
export class Refusal {
  readonly status: number;
  readonly message: string;
  constructor(status: number, message: string) {
    this.status = status;
    this.message = message;
  }
}
export const refuse = (status: number, message: string) => new Refusal(status, message);

const GIB = 1024 ** 3;
const listed = (data: object[]) => ({ total: data.length, data });
export const DATA = '/srv/dev-disk-by-uuid-a';

export const disk = (number: number, more: object = {}) => ({
  devicename: `sd${'abcdefghijklmnopqrstuvwxyz'[number - 1]}`,
  canonicaldevicefile: `/dev/sd${'abcdefghijklmnopqrstuvwxyz'[number - 1]}`,
  devicefile: `/dev/disk/by-id/ata-EXAMPLE_DISK${number}`,
  devicelinks: [`/dev/disk/by-id/ata-EXAMPLE_DISK${number}`],
  model: 'EXAMPLE-2G',
  size: String(2 * GIB),
  temperature: '31',
  vendor: 'ATA',
  serialnumber: `DISK${number}`,
  overallstatus: 'GOOD',
  powermode: 'UNKNOWN',
  ...more,
});
export const filesystem = (name: string, device: string, more: object = {}) => ({
  devicename: device,
  devicefile: `/dev/disk/by-uuid/${name}`,
  canonicaldevicefile: `/dev/${device}`,
  parentdevicefile: `/dev/${device}`,
  uuid: `uuid-${name}`,
  label: name,
  type: 'ext4',
  mounted: true,
  mountpoint: name === 'data' ? DATA : `/srv/${name}`,
  used: '512.00 MiB',
  available: String(1.4 * GIB),
  size: String(2 * GIB),
  percentage: 27,
  comment: '',
  status: 1,
  ...more,
});
export const raid = (more: object = {}) => ({
  name: '',
  devicefile: '/dev/md0',
  uuid: '0:0:0:0',
  level: 'raid1',
  numdevices: 2,
  devices: ['/dev/sda', '/dev/sdb'],
  size: String(2 * GIB),
  state: 'clean',
  syncaction: 'idle',
  ...more,
});
export const cron = (uuid: string, more: object = {}) => ({
  uuid,
  enable: true,
  execution: 'exactly',
  comment: 'Clean up',
  type: 'userdefined',
  minute: '30',
  everynminute: false,
  hour: '4',
  everynhour: false,
  month: '*',
  dayofmonth: '*',
  everyndayofmonth: false,
  dayofweek: '*',
  username: 'root',
  command: 'echo cleaned',
  ...more,
});

const usual: Record<string, unknown> = {
  'System.getInformation': {
    ts: 1_798_807_900,
    hostname: 'store.home.example',
    version: '8.11.0-3 (Synchrony)',
    cpuModelName: 'Example CPU',
    cpuUtilization: 12.5,
    cpuBusyTicks: 100,
    cpuTotalTicks: 1000,
    cpuCores: '2',
    memTotal: String(4 * GIB),
    memUsed: String(GIB),
    memAvailable: String(3 * GIB),
    kernel: 'Linux 6.12.123+deb13-amd64',
    uptime: 86_400.33,
    loadAverage: { '1min': 0.5, '5min': 0.4, '15min': 0.3 },
    rebootRequired: false,
  },
  'Network.enumerateDevices': [
    {
      devicename: 'enp0s3',
      type: 'ethernet',
      address: '192.0.2.10',
      address6: 'fe80::1',
      ether: '02:00:00:00:00:10',
      stats: { rx_bytes: 1000, tx_bytes: 500 },
    },
    { devicename: 'docker0', type: 'bridge', address: '172.17.0.1', ether: '02:42:00:00:00:01', stats: [] },
  ],
  'FileSystemMgmt.getList': listed([filesystem('data', 'md0'), filesystem('media', 'sdc')]),
  'Smart.getList': listed([disk(1), disk(2), disk(3)]),
  'MdMgmt.enumerateDevices': [raid()],
  'ShareMgmt.getList': listed([
    {
      uuid: 'share-1',
      name: 'photos',
      comment: '',
      mntent: { devicefile: '/dev/md0', dir: DATA },
      absdirpath: `${DATA}/photos/`,
    },
  ]),
  'Services.getStatus': listed([
    { name: 'nfs', title: 'NFS', enabled: false, running: false },
    { name: 'ssh', title: 'SSH', enabled: true, running: true },
  ]),
  'Cron.getList': listed([
    cron('one'),
    cron('two', { comment: 'Nightly backup', command: 'rsync a b' }),
    cron('three', { comment: '', execution: 'daily', command: 'exit 3', enable: false }),
  ]),
  'Smart.getScheduleList': listed([
    {
      uuid: 'four',
      enable: true,
      type: 'S',
      devicefile: '/dev/sda',
      hour: '2',
      dayofmonth: '*',
      month: '*',
      dayofweek: '7',
    },
  ]),
  'Apt.enumerateUpgraded': [],
};

interface Login {
  status?: number;
  entry?: object;
}

export function nas(more: Record<string, unknown> = {}, { status, entry }: Login = {}) {
  const answers = { ...usual, ...more };
  const calls: [name: string, params: Values | null][] = [];
  const failed = (code: number, message: string) =>
    reply(code, { response: null, error: { code: 0, message, trace: '' } });
  const answer = ({ service, method, params }: { service: string; method: string; params: Values | null }) => {
    const name = `${service}.${method}`;
    calls.push([name, params]);
    if (name === 'Session.login') {
      if (status) return failed(status, 'Incorrect username or password.');
      return {
        response: entry ?? { username: 'labstead', status: 'authenticated', permissions: { role: 'admin' } },
        error: null,
      };
    }
    if (!(name in answers)) return failed(500, `RPC service '${service}' not found.`);
    const found = answers[name];
    const response = typeof found === 'function' ? found(params) : found;
    return response instanceof Refusal ? failed(response.status, response.message) : { response, error: null };
  };
  return {
    answers: { 'POST /rpc.php': ({ body }: { body?: unknown }) => answer(body as Parameters<typeof answer>[0]) },
    calls,
  };
}
