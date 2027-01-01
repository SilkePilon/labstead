import { definePlugin, device, HostError, internet, machine } from '@labstead/sdk';
import { ask, command, fields } from './src/api.ts';
import { collectDevices, reconnect } from './src/devices.ts';
import { collectSystem } from './src/system.ts';

const accessList = {
  labstead: {
    description: 'Labstead',
    read: {
      ubus: {
        system: ['board', 'info'],
        'network.interface': ['dump'],
        'network.device': ['status'],
        'luci-rpc': ['getDHCPLeases', 'getHostHints'],
        iwinfo: ['devices', 'assoclist'],
        'hostapd.*': ['get_clients'],
        file: ['read', 'exec'],
      },
      file: {
        '/proc/stat': ['read'],
        '/sys/devices/virtual/net/*/brforward': ['read'],
        '/sys/devices/virtual/thermal/thermal_zone0/temp': ['read'],
        '/sbin/ip neigh show': ['exec'],
      },
    },
    write: { ubus: { system: ['reboot'], 'hostapd.*': ['del_client'] } },
  },
};

export default definePlugin({
  id: 'openwrt',
  name: 'OpenWrt',
  what: 'Router, Wi-Fi, devices and the internet line',
  about: 'Shows the load of a router with OpenWrt, the internet line and every device, and reboots the router.',
  group: 'Network',
  popular: 36,
  logo: 'openwrt',
  provides: { machine, internet, device },
  rank: { machine: 40, device: 10 },
  finds: [
    { port: 443, https: true, probe: { path: '/', contains: 'cgi-bin/luci' } },
    { port: 80, probe: { path: '/', contains: 'cgi-bin/luci' } },
  ],
  connect: {
    fields,
    guide: {
      get: 'Create user',
      steps: [
        'Sign in to the router as root with *ssh*',
        'Run the two commands below with a new password',
        'Enter the user name and that password here',
      ],
      commands: [
        {
          label: 'Access list',
          text: `cat > /usr/share/rpcd/acl.d/labstead.json <<'END'\n${JSON.stringify(accessList)}\nEND`,
        },
        {
          label: 'User',
          text: [
            'uci add rpcd login',
            'uci set rpcd.@login[-1].username=labstead',
            'uci set rpcd.@login[-1].password="$(uhttpd -m CHOOSE-A-PASSWORD)"',
            'uci add_list rpcd.@login[-1].read=labstead',
            'uci add_list rpcd.@login[-1].write=labstead',
            'uci commit rpcd && service rpcd restart',
          ].join('\n'),
          what: 'Leave the line with write out to only read',
        },
      ],
      access: 'Only what the list names',
      docs: 'https://openwrt.org/docs/techref/ubus',
    },
    test: async (lab) => {
      const [board] = await ask(lab, [['system', 'board']]);
      if (!board) throw new HostError('denied', 'This user has no rights. Check the access list on the router');
      return { name: 'OpenWrt', version: board.release?.version, about: board.model };
    },
  },
  collect: {
    system: { every: '30s', gives: ['machine', 'internet'], run: collectSystem },
    devices: { every: '30s', gives: ['device'], run: collectDevices },
  },
  actions: {
    reboot: {
      on: 'machine',
      confirm: 'Reboot {name}? The network stops meanwhile.',
      run: (lab) => command(lab, ['system', 'reboot']),
    },
    reconnect: { on: 'device', when: { state: ['online'] }, run: (lab, { item }) => reconnect(lab, item.id) },
  },
});
