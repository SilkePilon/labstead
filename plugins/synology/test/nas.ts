type Values = Record<string, unknown>;
type Answer = unknown | ((values: Values) => unknown);

export class Refusal {
  readonly code: number;
  constructor(code: number) {
    this.code = code;
  }
}
export const refuse = (code: number) => new Refusal(code);

const TB = 1000 ** 4;
const progress = { percent: '-1', step: 'none' };
const normal = { detail: 'pool_normal', show_attention: false, show_danger: false, summary_status: 'normal' };
const letters = 'abcdefghijklmnopqrstuvwxyz';

export const drive = (number: number, more: object = {}) => ({
  id: `sd${letters[number - 1]}`,
  name: `Drive ${number}`,
  longName: `Drive ${number}`,
  device: `/dev/sd${letters[number - 1]}`,
  diskType: 'SATA',
  isSsd: false,
  model: 'EXAMPLE-80      ',
  vendor: 'ACME    ',
  serial: `SERIAL${String(number).padStart(2, '0')}`,
  size_total: String(8 * TB),
  temp: 34 + (number % 6),
  status: 'normal',
  overview_status: 'normal',
  smart_status: 'normal',
  smart_testing: false,
  smart_test_support: true,
  unc: 0,
  remain_life: -1,
  below_remain_life_thr: false,
  used_by: 'reuse_1',
  ...more,
});

export const pool = (disks: string[], more: object = {}) => ({
  id: 'reuse_1',
  num_id: 1,
  status: 'normal',
  summary_status: 'normal',
  space_status: normal,
  device_type: 'shr_with_1_disk_protect',
  raidType: 'multiple',
  pool_path: 'reuse_1',
  space_path: '/dev/vg1',
  disks,
  spares: [],
  size: { total: String(24 * TB), used: String(24 * TB) },
  pool_child: [{ id: 'volume_1', size: { total: String(24 * TB) } }],
  progress,
  data_scrubbing: { can_do_manual: true, can_do_schedule: true, reason: '' },
  scrubbingStatus: 'schedule_done',
  last_done_time: 1_798_000_000,
  ...more,
});

export const volume = (more: object = {}) => ({
  id: 'volume_1',
  num_id: 1,
  status: 'normal',
  summary_status: 'normal',
  space_status: { ...normal, detail: 'fs_normal' },
  device_type: 'shr_with_1_disk_protect',
  pool_path: 'reuse_1',
  vol_path: '/volume1',
  fs_type: 'btrfs',
  size: { total: String(23 * TB), used: String(9 * TB) },
  progress,
  ...more,
});

export const storage = (count = 4, more: { pool?: object; volume?: object; drives?: Record<number, object> } = {}) => {
  const disks = Array.from({ length: count }, (_, index) => drive(index + 1, more.drives?.[index + 1]));
  return {
    disks,
    storagePools: [
      pool(
        disks.map(({ id }) => id),
        more.pool,
      ),
    ],
    volumes: [volume(more.volume)],
  };
};

const share = (number: number, name: string, used: number, quota = 0) => ({
  name,
  uuid: `00000000-0000-4000-8000-00000000000${number}`,
  vol_path: '/volume1',
  desc: '',
  is_usb_share: false,
  quota_value: quota,
  share_quota_used: used,
});

const since = '2026-12-31T02:48:59.391Z';
const container = (number: number, name: string, image: string, more: object = {}) => ({
  id: String(number).repeat(64),
  name,
  image,
  status: 'running',
  up_status: 'Up 5 hours',
  created: 1_798_685_338,
  is_package: false,
  Labels: {
    'com.docker.compose.project': 'photos',
    'com.docker.compose.service': name.split('-')[1],
    'com.docker.compose.container-number': '1',
  },
  State: {
    Dead: false,
    Error: '',
    ExitCode: 0,
    FinishedAt: '0001-01-01T00:00:00Z',
    OOMKilled: false,
    Paused: false,
    Restarting: false,
    Running: true,
    StartedAt: since,
    Status: 'running',
  },
  ...more,
});
export const containers = [
  container(1, 'photos-server-1', 'ghcr.io/immich-app/immich-server:v3.1.0'),
  container(2, 'photos-database-1', 'postgres:17'),
  container(3, 'jellyfin', 'jellyfin/jellyfin:12.3.0', { Labels: {} }),
];
const portOf: Record<string, string> = { 'photos-server-1': '2283', jellyfin: '8096' };

const inspect = ({ name }: Values) => {
  const one = containers.find((candidate) => candidate.name === name);
  if (!one) return refuse(117);
  const port = portOf[one.name];
  return {
    details: {
      Id: one.id,
      Created: since,
      Name: `/${one.name}`,
      Image: `sha256:${one.id}`,
      RestartCount: 0,
      State: one.State,
      Config: { Image: one.image, Env: ['DB_PASSWORD=never-shown'], Labels: one.Labels },
      HostConfig: {
        NetworkMode: 'bridge',
        RestartPolicy: { Name: 'always' },
        PortBindings: port ? { [`${port}/tcp`]: [{ HostIp: '', HostPort: port }] } : {},
      },
      Mounts: [],
      NetworkSettings: { Networks: {} },
    },
    profile: {},
  };
};

let rounds = 0;
const stats = () => {
  rounds++;
  return Object.fromEntries(
    containers.map(({ id, name }, index) => [
      id,
      {
        id,
        name: `/${name}`,
        read: new Date(1_798_700_000_000 + rounds * 10_000).toISOString(),
        preread: '0001-01-01T00:00:00Z',
        cpu_stats: { cpu_usage: { total_usage: rounds * (index + 1) * 1e9 }, system_cpu_usage: 1e15 },
        memory_stats: { usage: 300 * 1024 ** 2, stats: { total_inactive_file: 100 * 1024 ** 2 } },
      },
    ]),
  );
};

const pack = (id: string, name: string, version: string, more: object = {}) => ({
  id,
  name,
  version,
  timestamp: 1_798_660_958_274,
  additional: {
    status: 'running',
    startable: true,
    install_type: '',
    beta: false,
    description: 'Organizes photos. Shares albums with others.',
    dsm_apps: `SYNO.SDS.${id}.Application `,
    ...more,
  },
});
export const packages = [
  pack('ContainerManager', 'Container Manager', '24.0.2-1606'),
  pack('SynologyPhotos', 'Synology Photos', '1.9.1-10918'),
  pack('HyperBackup', 'Hyper Backup', '4.1.1-3850'),
  pack('FileStation', 'File Station', '1.4.2-1565', { install_type: 'system', startable: false }),
  pack('Node.js_v26', 'Node.js v26', '26.1.0-1001', { startable: false, dsm_apps: '' }),
];
export const offer = (id: string, version: string, more: object = {}) => ({
  id,
  package: id,
  dname: id,
  version,
  beta: false,
  type: 0,
  changelog: '<h4>Fixed Issues</h4><ol><li>Fixed a crash &amp; more.</li></ol>',
  link: `https://packages.example.com/${id}.spk`,
  md5: '00000000000000000000000000000001',
  size: 90_000_000,
  is_security_version: false,
  qupgrade: true,
  silent_upgrade: true,
  ...more,
});

const clock = (now: number) => {
  const [day, date, month, year, time] = new Date(now + 3_600_000).toUTCString().replace(',', '').split(' ');
  return `${day} ${month} ${date} ${time} ${year}`;
};

export const usual: Record<string, Answer> = {
  'SYNO.DSM.Info getinfo': () => ({
    codepage: 'enu',
    model: 'DS923+',
    ram: 8192,
    serial: '0000PDN000001',
    temperature: 41,
    temperature_warn: false,
    time: clock(Date.now()),
    uptime: 864_000,
    version: '72806',
    version_string: 'DSM 7.2.2-72806 Update 2',
  }),
  'SYNO.Core.System info': {
    cpu_cores: '4',
    cpu_vendor: 'AMD',
    cpu_family: 'Ryzen',
    cpu_series: 'R1600',
    model: 'DS923+',
    serial: '0000PDN000001',
    sys_temp: 41,
  },
  'SYNO.Core.System.Status get': { is_system_crashed: false, upgrade_ready: false },
  'SYNO.DSM.Network list': {
    dns: ['192.0.2.1'],
    gateway: '192.0.2.1',
    hostname: 'nas',
    interfaces: [
      {
        id: 'eth0',
        ip: [{ address: '192.0.2.10', netmask: '255.255.255.0' }],
        ipv6: [{ address: 'fe80::1', prefix_length: 64, scope: 'link' }],
        mac: '02-00-00-00-00-10',
        type: 'lan',
      },
      { id: 'eth1', ip: [{ address: '169.254.1.2' }], mac: '02-00-00-00-00-11', type: 'lan' },
      { id: 'docker0', ip: [{ address: '172.17.0.1' }], mac: '02-42-00-00-00-01', type: 'bridge' },
    ],
  },
  'SYNO.Core.System.Utilization get': {
    cpu: { '1min_load': 62, '5min_load': 40, '15min_load': 30, user_load: 9, system_load: 3, other_load: 1 },
    memory: {
      total_real: 8_000_000,
      avail_real: 1_000_000,
      buffer: 100_000,
      cached: 4_900_000,
      total_swap: 4_000_000,
      avail_swap: 3_900_000,
    },
    network: [
      { device: 'total', rx: 125_000, tx: 64_000 },
      { device: 'eth0', rx: 125_000, tx: 64_000 },
    ],
  },
  'SYNO.Core.ExternalDevice.UPS get': { enable: false, status: 'usb_ups_status_unknown', charge: 0, runtime: 0 },
  'SYNO.Storage.CGI.Storage load_info': storage(),
  'SYNO.Core.Share list': {
    shares: [
      share(1, 'photos', 5_000_000),
      share(2, 'documents', 300_000.5, 512_000),
      { ...share(3, 'usbshare1', 0), is_usb_share: true },
    ],
    total: 3,
  },
  'SYNO.Storage.CGI.Storage get_sche_task_list': {
    data_scrubbing: { tasks: [{ next_run_time: 1_801_000_000, status: 'ready', target: ['reuse_1'] }] },
    smart: { tasks: [] },
  },
  'SYNO.Storage.CGI.Smart.Scheduler list': {
    items: [{ id: 3, task_name: 'Disk test', enabled: true, can_run: true, next_trigger_time: '2027-01-29 04:00' }],
    total: 1,
  },
  'SYNO.Core.TaskScheduler list': {
    tasks: [
      {
        id: 11,
        name: 'Clean downloads',
        type: 'script',
        action: 'Run: /volume1/scripts/clean.sh',
        enable: true,
        can_run: true,
        real_owner: 'root',
        next_trigger_time: '2027-01-02 03:00',
      },
      { id: 12, name: 'Nightly', type: 'backup', action: 'Backup to other NAS', enable: true, real_owner: 'root' },
    ],
    total: 2,
  },
  'SYNO.Core.TaskScheduler get_history_status_list': [
    {
      exit_code: 0,
      exit_type: 'normal',
      start_time: '2027-01-01 03:00:01',
      stop_time: '2027-01-01 03:00:06',
      timestamp: '1798768801',
    },
  ],
  'SYNO.Docker.Container list': { containers, limit: 3, offset: 0, total: 3 },
  'SYNO.Docker.Container get': inspect,
  'SYNO.Docker.Container stats': stats,
  'SYNO.Docker.Container.Log get': {
    logs: [
      { created: '2026-12-31T02:49:02.000Z', docid: '2', stream: 'stdout', text: 'ready\n' },
      { created: '2026-12-31T02:49:01.000Z', docid: '1', stream: 'stdout', text: 'starting\n' },
    ],
    total: 2,
  },
  'SYNO.Core.Package list': { packages, total: packages.length },
  'SYNO.Core.Package.Server list': { packages: [offer('ContainerManager', '24.0.2-1606')], beta_packages: [] },
  'SYNO.Core.Upgrade.Server check': { update: { available: false } },
  'SYNO.Core.SyslogClient.Log list': {
    items: [
      {
        time: '2027/01/01 09:00:00',
        level: 'info',
        logtype: 'System',
        descr: 'System started to boot up.',
        who: 'SYSTEM',
      },
      {
        time: '2027/01/01 08:59:00',
        level: 'warn',
        logtype: 'System',
        descr: 'System booted up from an improper shutdown.',
        who: 'SYSTEM',
      },
      {
        time: '2027/01/01 08:00:00',
        level: 'info',
        logtype: 'System',
        descr: 'Package [Plex] was updated.',
        who: 'SYSTEM',
      },
      {
        time: '2027/01/01 07:00:00',
        level: 'warn',
        logtype: 'System',
        descr: 'User [alex] from [192.0.2.77] failed to sign in to [DSM].',
        who: 'alex',
      },
      {
        time: '2027/01/01 06:00:00',
        level: 'err',
        logtype: 'System',
        descr: 'System failed to start [Plex].',
        who: 'SYSTEM',
      },
    ],
    total: 5,
  },
};

const apiOf = (path: string, maxVersion = 7) => ({ path, minVersion: 1, maxVersion, requestFormat: 'JSON' });

export interface Login {
  user?: string;
  code?: string;
  device?: string;
  error?: number;
  version?: number;
}

export function nas(more: Record<string, Answer> = {}, login: Login = {}) {
  const answers = { ...usual, ...more };
  const calls: [name: string, values: Values][] = [];
  const logins: Record<string, string>[] = [];
  const sessions = new Set<string>();
  const failed = (code: number) => ({ error: { code }, success: false });

  const signIn = (form: Record<string, string>) => {
    logins.push(form);
    if (login.error) return failed(login.error);
    if (login.code && form.device_id !== login.device) {
      if (!form.otp_code) return failed(403);
      if (form.otp_code !== login.code) return failed(404);
    }
    const sid = `session-${logins.length}`;
    sessions.add(sid);
    return {
      success: true,
      data: {
        sid,
        ...(form.enable_device_token && login.device ? { did: login.device, device_id: login.device } : {}),
      },
    };
  };

  const entry = (form: Record<string, string>): unknown => {
    const { api, method, version: _version, _sid, ...rest } = form;
    if (api === 'SYNO.API.Auth') return signIn(form);
    if (!sessions.has(_sid!)) return failed(119);
    const name = `${api} ${method}`;
    const values = Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, JSON.parse(value)]));
    calls.push([name, values]);
    if (!(name in answers)) return failed(Object.keys(answers).some((one) => one.startsWith(`${api} `)) ? 103 : 102);
    const found = answers[name];
    const answer = typeof found === 'function' ? (found as (values: Values) => unknown)(values) : found;
    return answer instanceof Refusal
      ? failed(answer.code)
      : { success: true, ...(answer === null ? {} : { data: answer }) };
  };

  const info = {
    success: true,
    data: { 'SYNO.API.Auth': apiOf(login.version === 6 ? 'auth.cgi' : 'entry.cgi', login.version ?? 7) },
  };
  return {
    answers: {
      'GET /webapi/query.cgi': info,
      'POST /webapi/entry.cgi': ({ body }: { body?: unknown }) => entry(body as Record<string, string>),
      'POST /webapi/auth.cgi': ({ body }: { body?: unknown }) => signIn(body as Record<string, string>),
    },
    calls,
    logins,
    sessions,
    entry,
    info,
  };
}
