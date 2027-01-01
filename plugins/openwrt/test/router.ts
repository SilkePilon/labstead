import type { Row } from '../../_arr/api.ts';

type Results = Record<string, unknown>;
const neighbor = (ip: string, mac: string, state: string, card = 'br-lan') =>
  `${ip} dev ${card} lladdr ${mac} ref 1 used 0/0/0 probes 1 ${state}`;
const forwarding = (entries: string[]) =>
  btoa(
    entries
      .map((entry) => {
        const [mac = '', local] = entry.split(' ');
        const bytes = [...mac.match(/../g)!.map((byte) => Number.parseInt(byte, 16)), 1, local ? 1 : 0];
        return String.fromCharCode(...bytes, 0x94, 9, 0, 0, 0, 0, 0, 0);
      })
      .join(''),
  );
export const phone = '02:00:5e:00:53:01';
export const results: Results = {
  'system.board': {
    ...{ kernel: '6.12.122', hostname: 'router', system: 'MediaTek MT7981', model: 'GL.iNet GL-MT3000' },
    release: { distribution: 'OpenWrt', version: '25.12.7' },
  },
  'system.info': {
    ...{ uptime: 3600, load: [32_768, 960, 224], root: { total: 100_000, used: 25_000 } },
    memory: { total: 500_000_000, free: 100_000_000, buffered: 1, available: 300_000_000 },
  },
  'network.interface.dump': {
    interface: [
      { interface: 'lan', up: true, l3_device: 'br-lan', 'ipv4-address': [{ address: '192.0.2.1', mask: 24 }] },
      { interface: 'loopback', up: true, l3_device: 'lo', 'ipv4-address': [{ address: '127.0.0.1', mask: 8 }] },
      {
        ...{ interface: 'wan', up: true, uptime: 3000, l3_device: 'eth1' },
        ...{ 'ipv4-address': [{ address: '203.0.113.5', mask: 24 }], route: [{ target: '0.0.0.0', mask: 0 }] },
      },
    ],
  },
  'network.device.status': {
    'br-lan': { type: 'bridge', macaddr: '02:00:5e:00:53:a1', statistics: { rx_bytes: 5, tx_bytes: 5 } },
    eth0: { type: 'Network device', macaddr: '02:00:5e:00:53:a1' },
    eth1: { type: 'Network device', macaddr: '02:00:5e:00:53:a2', statistics: { rx_bytes: 1000, tx_bytes: 100 } },
    lo: { type: 'Network device', macaddr: '00:00:00:00:00:00' },
  },
  'file.read /proc/stat': { data: 'cpu  100 0 100 800 0 0 0 0 0 0\ncpu0 1 1 1 1\n' },
  'file.read /sys/devices/virtual/thermal/thermal_zone0/temp': { data: '51250\n' },
  'iwinfo.devices': { devices: ['phy0-ap0'] },
  'iwinfo.assoclist': { results: [{ mac: phone.toUpperCase(), signal: -60, noise: -95, inactive: 20 }] },
  'hostapd.phy0-ap0.get_clients': { clients: { [phone]: { signal: -60, bytes: { rx: 1000, tx: 9000 } } } },
  'file.read /sys/devices/virtual/net/br-lan/brforward': { data: forwarding(['02005e005302', '02005e0053a1 local']) },
  'luci-rpc.getDHCPLeases': {
    dhcp_leases: [
      { hostname: 'alex-phone', macaddr: '02:00:5E:00:53:01', ipaddr: '192.0.2.154' },
      { hostname: 'printer', macaddr: '02:00:5E:00:53:03', ipaddr: '192.0.2.156' },
    ],
  },
  'luci-rpc.getHostHints': { '02:00:5E:00:53:02': { ipaddrs: ['192.0.2.155'], name: 'alex-laptop.lan' } },
  'file.exec /sbin/ip': {
    code: 0,
    stdout: [
      neighbor('192.0.2.154', phone, 'REACHABLE'),
      neighbor('192.0.2.155', '02:00:5e:00:53:02', 'STALE'),
      neighbor('192.0.2.156', '02:00:5e:00:53:03', 'STALE'),
      neighbor('192.0.2.157', '02:00:5e:00:53:04', 'FAILED'),
      neighbor('203.0.113.1', '02:00:5e:00:53:a9', 'REACHABLE', 'eth1'),
      neighbor('fe80::5eff:fe00:5303', '02:00:5e:00:53:03', 'REACHABLE'),
    ].join('\n'),
  },
  'system.reboot': {},
  'hostapd.phy0-ap0.del_client': {},
};

export class Router {
  readonly results: Results = { ...results };
  readonly calls: [name: string, input: Row][] = [];
  logins = 0;
  isRefusing = false;
  stale = 0;

  readonly answer = ({ body }: { body?: unknown }) => {
    const one = (call: Row) => this.#one(call);
    return Array.isArray(body) ? body.map(one) : one(body as Row);
  };
  #one({ id, params }: Row) {
    const [session, object, method, input] = params as [string, string, string, Row];
    const name = `${object}.${method}`;
    const reply = (value: object) => ({ jsonrpc: '2.0', id, ...value });
    if (name === 'session.login') {
      this.logins++;
      return reply({ result: this.isRefusing ? [6] : [0, { ubus_rpc_session: `made-up-${this.logins}` }] });
    }
    this.calls.push([name, input]);
    if (this.stale > 0 && session === `made-up-${this.stale}`)
      return reply({ error: { code: -32_002, message: 'Access denied' } });
    const key = object === 'file' ? `${name} ${input.path ?? input.command}` : name;
    return reply({ result: key in this.results ? [0, this.results[key]] : [6] });
  }
}
