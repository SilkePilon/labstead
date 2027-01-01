import { fault, fixture, openPlugin, type PluginOptions, reply, series } from '@labstead/kit/test';
import { expect, it } from 'vitest';

const folder = new URL('..', import.meta.url);
const api = '/api2/json';
const task = 'UPID:pve:0000:0000:6B3725DD:qmstart:101:labstead@pve!control:';
const taskPath = `${api}/nodes/pve/tasks/${encodeURIComponent(task)}`;

async function open({ answers, ...options }: PluginOptions = {}) {
  return openPlugin(folder, {
    answers: {
      ...(await fixture(new URL('./fixtures/cluster.json', import.meta.url))),
      'ssh.run pveversion': fault('input'),
      [`POST ${api}/nodes/pve/apt/update`]: { data: null },
      [`POST ${api}/nodes/pve2/apt/update`]: { data: null },
      [`GET ${taskPath}/status`]: { data: { status: 'stopped', exitstatus: 'OK' } },
      [`GET ${taskPath}/log`]: {
        data: [
          { n: 1, t: 'starting' },
          { n: 2, t: 'TASK OK' },
        ],
      },
      ...answers,
    },
    fields: { address: 'https://service.example:8006', token: 'secret' },
    ...options,
  });
}
type Resource = Record<string, unknown> & { id: string };
const resources = async () =>
  (await fixture(new URL('./fixtures/cluster.json', import.meta.url)))[`GET ${api}/cluster/resources`] as {
    data: Resource[];
  };
const rightsOnly = (...rights: string[]) => ({
  [`GET ${api}/access/permissions`]: { data: { '/': Object.fromEntries(rights.map((right) => [right, 1])) } },
});

it('shows the cluster with its nodes, guests and storage', async () => {
  await using plugin = await open();
  expect(await plugin.test()).toMatchObject({ name: 'home', version: '9.2.2', about: 'With control, 2 nodes' });
  const found = await plugin.collect('state', 'details');
  expect(found.platform).toMatchObject([{ name: 'home', state: 'online', version: '9.2.2', type: 'virtualization' }]);
  const byId = new Map(found.machine!.map((one) => [one.id, one]));
  expect([...byId.keys()].sort()).toEqual(['lxc/200', 'lxc/201', 'node/pve', 'node/pve2', 'qemu/100', 'qemu/101']);
  expect(byId.get('node/pve')).toMatchObject({ type: 'physical', state: 'online', os: 'Proxmox VE', arch: 'amd64' });
  expect(byId.get('qemu/100')).toMatchObject({
    name: 'media',
    type: 'virtual',
    host: 'node/pve',
    state: 'online',
    os: 'Alpine Linux',
    autostart: true,
    tags: ['media'],
  });
  expect(byId.get('qemu/100').uuid).toMatch(/^[0-9a-f-]{36}$/);
  expect(byId.get('qemu/100').macs).toHaveLength(1);
  expect(byId.get('qemu/100').diskUsed).toBeLessThan(byId.get('qemu/100').diskSize);
  expect(byId.get('qemu/101')).toMatchObject({ state: 'stopped', autostart: false });
  expect(byId.get('qemu/101').cannot).toEqual(expect.arrayContaining(['shutdown', 'reboot', 'terminal', 'runner']));
  expect(byId.get('qemu/101').cannot).not.toContain('start');
  expect(byId.get('lxc/200')).toMatchObject({ type: 'container', os: 'Alpine Linux' });
  expect(byId.get('lxc/200').cannot).toEqual(expect.arrayContaining(['runner', 'suspend']));
  expect(found.volume!.map(({ name }) => name).sort()).toEqual([
    'local on pve',
    'local on pve2',
    'local-lvm on pve',
    'local-lvm on pve2',
    'tank on pve',
    'tank on pve2',
  ]);
  expect(found.issue).toEqual([]);
});

it('reads disks, pools, jobs, events and updates', async () => {
  await using plugin = await open();
  const found = await plugin.collect('state', 'details', 'disks', 'jobs', 'events', 'updates');
  expect(found.disk).toHaveLength(10);
  expect(found.disk!.find(({ path }) => path === '/dev/nvme0n1')).toMatchObject({
    type: 'ssd',
    temperature: 50,
    lifeLeft: 100,
  });
  expect(found.pool!.find(({ machine }) => machine === 'node/pve')).toMatchObject({
    layout: 'Mirror',
    state: 'healthy',
  });
  expect(found.job).toMatchObject([{ id: 'replication/201-0', every: 300_000, enabled: true }]);
  expect(found.event!.some(({ level }) => level === 'look')).toBe(true);
  const update = found.update!.find(({ id }) => id === 'packages/pve');
  expect(update).toMatchObject({ installed: '9.2.2', available: '9.3.1', type: 'packages', undo: false });
  expect(update.needs).toContain('reboot');
  expect(update.cannot).toEqual(['updates']);
});

it('tells about speed from two readings, also when the second one is not new', async () => {
  const first = await resources();
  const later = (seconds: number) => ({
    data: first.data.map((one) =>
      one.id === 'qemu/100'
        ? { ...one, uptime: Number(one.uptime) + seconds, netin: Number(one.netin) + seconds * 500 }
        : one,
    ),
  });
  await using plugin = await open({
    answers: { [`GET ${api}/cluster/resources`]: series(first, later(10), later(10)) },
  });
  const speed = async () => (await plugin.collect('state')).machine!.find(({ id }) => id === 'qemu/100').download;
  expect([await speed(), await speed(), await speed()]).toEqual([undefined, 500, 500]);
});

it('leaves templates out and marks guests of a lost node as offline', async () => {
  const { data } = await resources();
  const changed = data.map((one) => {
    if (one.id === 'node/pve2') return { ...one, status: 'offline' };
    return one.id === 'qemu/101' ? { ...one, template: 1 } : one;
  });
  const status = {
    data: [
      { type: 'cluster', name: 'home', quorate: 0, nodes: 2 },
      { type: 'node', name: 'pve', online: 1 },
      { type: 'node', name: 'pve2', online: 0 },
    ],
  };
  await using plugin = await open({
    answers: { [`GET ${api}/cluster/resources`]: { data: changed }, [`GET ${api}/cluster/status`]: status },
  });
  const { machine, issue } = await plugin.collect('state');
  expect(machine!.map(({ id }) => id)).not.toContain('qemu/101');
  expect(
    machine!
      .filter(({ state }) => state === 'offline')
      .map(({ id }) => id)
      .sort(),
  ).toEqual(['lxc/201', 'node/pve2']);
  expect(issue).toMatchObject([
    { id: 'quorum', level: 'bad', why: '1 of 2 nodes is offline. Guests cannot be started or changed' },
  ]);
});

it('starts a guest and follows the task', async () => {
  await using plugin = await open({ answers: { [`POST ${api}/nodes/pve/qemu/101/status/start`]: { data: task } } });
  await plugin.collect('state');
  expect((await plugin.act('start', 'qemu/101')).steps).toEqual(['starting']);
  expect((await plugin.collect('state')).machine!.find(({ id }) => id === 'qemu/101').state).toBe('online');
  plugin.answer(`GET ${taskPath}/status`, { data: { status: 'stopped', exitstatus: 'start failed: no space' } });
  await expect(plugin.act('start', 'qemu/101')).rejects.toThrow('start failed: no space');
});

it('goes on following a task when the API is away for a moment', async () => {
  await using plugin = await open({
    answers: {
      [`POST ${api}/nodes/pve/qemu/100/status/shutdown`]: { data: task },
      [`GET ${taskPath}/status`]: series(fault('refused'), { data: { status: 'stopped', exitstatus: 'OK' } }),
    },
  });
  await plugin.collect('state');
  await plugin.act('shutdown', 'qemu/100');
  expect(plugin.changes.at(-1)).toMatchObject({ method: 'POST', body: 'timeout=180' });
});

it('moves a guest only where it can run', async () => {
  const conditions = {
    running: 1,
    local_disks: [
      { volid: 'local-lvm:vm-100-disk-0' },
      { volid: 'local-lvm:vm-100-cloudinit', cdrom: 1, is_cloudinit: 1 },
    ],
    local_resources: [],
    not_allowed_nodes: { pve2: {} },
  };
  await using plugin = await open({
    answers: {
      [`GET ${api}/nodes/pve/qemu/100/migrate`]: { data: conditions },
      [`POST ${api}/nodes/pve/qemu/100/migrate`]: { data: task },
    },
  });
  await plugin.collect('state');
  await plugin.act('move', 'qemu/100', { host: 'node/pve2' });
  expect(plugin.changes.at(-1)!.body).toBe('target=pve2&online=1&with-local-disks=1');
  plugin.answer(`GET ${api}/nodes/pve/qemu/100/migrate`, {
    data: { ...conditions, not_allowed_nodes: { pve2: { unavailable_storages: ['fast'] } } },
  });
  await expect(plugin.act('move', 'qemu/100', { host: 'pve2' })).rejects.toThrow('pve2 does not have the storage fast');
  await expect(plugin.act('move', 'qemu/100', { host: 'pve' })).rejects.toThrow('It already runs on pve');
});

it('says which right is missing', async () => {
  await using empty = await open({ answers: { [`GET ${api}/access/permissions`]: { data: {} } } });
  await expect(empty.test()).rejects.toThrow('The API token has no rights');
  await using few = await open({ answers: rightsOnly('Sys.Audit', 'Datastore.Audit') });
  await expect(few.test()).rejects.toThrow('The API token lacks VM.Audit for guests');
  await using reader = await open({ answers: rightsOnly('Sys.Audit', 'Sys.Syslog', 'Datastore.Audit', 'VM.Audit') });
  const { about, cannot } = (await reader.test()) as { about: string; cannot: string[] };
  expect(about).toBe('Read only, 2 nodes');
  expect(cannot).toEqual(expect.arrayContaining(['start', 'move', 'setup', 'updates']));
  await reader.collect('state');
  reader.answer(
    `POST ${api}/nodes/pve/qemu/101/status/start`,
    reply(403, '{"message":"Permission check failed (/vms/101, VM.PowerMgmt)\\n","data":null}'),
  );
  await expect(reader.act('start', 'qemu/101')).rejects.toThrow('The API token lacks VM.PowerMgmt on /vms/101');
});

it('plans and saves settings of a guest', async () => {
  await using plugin = await open({ answers: { [`PUT ${api}/nodes/pve/qemu/101/config`]: { data: null } } });
  await plugin.collect('state');
  const item = plugin.stage.one('machine', 'qemu/101');
  const change = { memory: 2 ** 30, restart: 'always' };
  const { files } = await plugin.call('setup.plan', { item, change });
  expect(files).toMatchObject([{ path: '/etc/pve/nodes/pve/qemu-server/101.conf' }]);
  expect(files[0].after).toContain('memory: 1024\n');
  await plugin.call('setup.apply', { item, change, files });
  expect(plugin.changes.at(-1)!.body).toMatch(/^memory=1024&onboot=1&digest=/);
  await expect(plugin.call('setup.apply', { item, change, files: [{ ...files[0], before: 'old' }] })).rejects.toThrow(
    'The settings changed in the meantime',
  );
});

it('runs a command through the guest agent and keeps every letter', async () => {
  const agent = `${api}/nodes/pve/qemu/100/agent`;
  await using plugin = await open({
    answers: {
      [`POST ${agent}/exec`]: { data: { pid: 7 } },
      [`GET ${agent}/exec-status`]: {
        data: { exited: 1, exitcode: 3, 'out-data': 'caf\u00c3\u00a9\n', 'err-data': 'no\n' },
      },
    },
  });
  await plugin.collect('state');
  const item = plugin.stage.one('machine', 'qemu/100');
  const parts: unknown[] = [];
  for await (const part of await plugin.call('runner.run', { item, command: 'true', options: {} })) parts.push(part);
  expect(parts).toEqual([{ out: 'café\n' }, { err: 'no\n' }, { code: 3 }]);
});

it('explains what needs SSH', async () => {
  await using plugin = await open();
  await plugin.collect('state');
  const item = plugin.stage.one('machine', 'lxc/200');
  const run = async () => {
    for await (const _part of await plugin.call('runner.run', { item, command: 'true', options: {} }));
  };
  await expect(run()).rejects.toThrow('Running commands in a container needs SSH access to Proxmox VE');
});

it('opens a console with the ticket of Proxmox VE', async () => {
  const base = `${api}/nodes/pve/lxc/200`;
  const received: string[] = [];
  async function* consoleServer(path: string, _options: unknown, input: AsyncIterable<string | Uint8Array>) {
    received.push(path);
    const encoder = new TextEncoder();
    for await (const part of input) {
      const text = typeof part === 'string' ? part : new TextDecoder().decode(part);
      received.push(text);
      if (text.startsWith('labstead@pve!control:')) yield encoder.encode('OKlogin: ');
      if (text.startsWith('0:')) {
        yield encoder.encode('bye');
        return;
      }
    }
  }
  await using plugin = await open({
    answers: {
      [`POST ${base}/termproxy`]: { data: { port: 5900, ticket: 'PVEVNC:x', user: 'labstead@pve!control' } },
    },
    helpers: { 'http.socket': consoleServer },
  });
  await plugin.collect('state');
  const item = plugin.stage.one('machine', 'lxc/200');
  const keys = (async function* () {
    yield 'é\n';
    await new Promise((done) => setTimeout(done, 200));
  })();
  let text = '';
  for await (const part of await plugin.call('terminal.open', { item, cols: 80, rows: 24 }, keys))
    text += new TextDecoder().decode(part);
  expect(text).toBe('login: bye');
  expect(received).toEqual([
    `${base}/vncwebsocket?port=5900&vncticket=PVEVNC%3Ax`,
    'labstead@pve!control:PVEVNC:x\n',
    '1:80:24:',
    '0:3:é\n',
  ]);
});
