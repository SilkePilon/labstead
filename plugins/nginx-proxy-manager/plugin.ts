import { certificate, definePlugin, route } from '@labstead/sdk';
import { fields, mayChange, type ProxyLab, readMe, signIn } from './src/api.ts';
import { collectCertificates, renew } from './src/certificates.ts';
import { collectRoutes, turn } from './src/routes.ts';

interface Status {
  version?: { major: number; minor: number; revision: number } | string;
}

const aboutOf = ({ version }: Status) =>
  typeof version === 'object'
    ? { name: 'Nginx Proxy Manager', version: [version.major, version.minor, version.revision].join('.') }
    : { name: 'NPMplus', version: version?.match(/^\d{4}-\d\d-\d\d(-r\d+)?/)?.[0] };

async function test(lab: ProxyLab) {
  const [status, me] = await Promise.all([lab.get<Status>('/api/'), readMe(lab)]);
  return {
    ...aboutOf(status),
    cannot: [
      ...(mayChange(me, 'proxy_hosts') ? [] : ['turnOn', 'turnOff']),
      ...(mayChange(me, 'certificates') ? [] : ['renew']),
    ],
  };
}

export default definePlugin({
  id: 'nginx-proxy-manager',
  name: 'Nginx Proxy Manager',
  what: 'Addresses of apps and their certificates',
  about: 'Shows which address leads to which app, turns addresses on and off, and renews certificates.',
  group: 'Network',
  popular: 64,
  logo: 'nginx-proxy-manager',
  provides: { route, certificate },
  rank: { route: 20 },
  finds: [
    {
      images: ['jc21/nginx-proxy-manager'],
      charts: ['nginx-proxy-manager'],
      port: 81,
      probe: { path: '/api/', contains: '"setup"' },
    },
    { images: ['zoeyvid/npmplus'], port: 81, https: true },
    { images: ['jlesage/nginx-proxy-manager'], port: 8181 },
  ],
  connect: {
    fields,
    cookies: true,
    session: signIn,
    guide: {
      get: 'Create user',
      steps: [
        'Open *Users* and select *Add User*, without *Administrator*',
        'Open *Permissions* of the user and choose *All Items* and *View Only*',
        'Choose *Manage* for what may be turned on, off or renewed here',
        'Open *Set Password* of the user, then enter its email and password',
      ],
      access: 'Read only, or what the user may manage',
      open: { label: 'Open users', path: '/users' },
      docs: 'https://nginxproxymanager.com/guide/',
    },
    test,
  },
  collect: {
    routes: { every: '1m', gives: ['route'], run: async (lab) => ({ route: await collectRoutes(lab) }) },
    certificates: {
      every: '1h',
      gives: ['certificate'],
      run: async (lab) => ({ certificate: await collectCertificates(lab) }),
    },
  },
  actions: {
    turnOn: {
      name: 'Turn on',
      icon: 'power',
      on: 'route',
      permission: 'change',
      what: 'Makes the address work again.',
      busy: 'Turning on…',
      done: 'Turned on',
      run: (lab, { item }) => turn(lab, item, 'enable'),
    },
    turnOff: {
      name: 'Turn off',
      icon: 'power',
      on: 'route',
      permission: 'change',
      what: 'The address, and others of the same entry, stop working until they are turned on.',
      confirm: 'Turn off {name}?',
      busy: 'Turning off…',
      done: 'Turned off',
      run: (lab, { item }) => turn(lab, item, 'disable'),
    },
    renew: { on: 'certificate', timeout: '12m', run: (lab, { item }) => renew(lab, item) },
  },
});
