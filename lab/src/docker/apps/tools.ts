import { call } from '../../http.ts';
import { waitFor } from '../../wait.ts';
import { engine, tryEngine } from '../host.ts';
import { addressesOf, ready, runScript, type SetUp } from './context.ts';

export const setUpVaultwarden: SetUp = async (secrets) => {
  const url = await ready(8222, '/alive');
  const token = secrets.VAULTWARDEN_ADMIN_TOKEN;
  const login = await call(`${url}/admin`, { form: { token }, accept: [303] });
  const cookie = login.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
  const users = (await call(`${url}/admin/users`, { headers: { cookie } })).json;
  for (const email of ['alex@example.com', 'sam@example.com']) {
    if (!users.some((user: any) => user.email === email))
      await call(`${url}/admin/invite`, { headers: { cookie }, json: { email } });
  }
  return { ...addressesOf(8222), adminToken: token };
};

export const setUpPortainer: SetUp = async (secrets) => {
  const url = await ready(9000, '/api/system/status');
  const password = secrets.PORTAINER_PASSWORD;
  const started = await call(`${url}/api/users/admin/check`, { accept: [404] });
  if (started.status === 404) {
    const logs = await tryEngine(['logs', 'portainer']);
    const setupToken = `${logs.stdout}${logs.stderr}`.match(/setup_token=\S*?([0-9a-f]{64})/)?.[1] ?? '';
    await call(`${url}/api/users/admin/init`, {
      headers: { 'x-setup-token': setupToken },
      json: { Username: 'alex', Password: password },
    });
  }
  const { jwt } = (await call(`${url}/api/auth`, { json: { Username: 'alex', Password: password } })).json;
  const headers = { authorization: `Bearer ${jwt}` };
  const endpoints = (await call(`${url}/api/endpoints`, { headers })).json;
  if (endpoints.length === 0) {
    const body = new FormData();
    body.set('Name', 'mini');
    body.set('EndpointCreationType', '1');
    await call(`${url}/api/endpoints`, { headers, method: 'POST', body });
  }
  const key = (
    await call(`${url}/api/users/1/tokens`, { headers, json: { password, description: `labstead-${Date.now()}` } })
  ).json;
  return { ...addressesOf(9000), username: 'alex', password, apiKey: key.rawAPIKey };
};

export const setUpDockge: SetUp = async (secrets) => {
  await ready(5001, '/');
  const password = secrets.DOCKGE_PASSWORD;
  await runScript('dockge', 'dockge.cjs', { password });
  return { ...addressesOf(5001), username: 'alex', password };
};

export const setUpNtfy: SetUp = async (secrets) => {
  const url = await ready(8084, '/v1/health');
  const password = secrets.NTFY_PASSWORD;
  await engine([
    'exec',
    '-e',
    `NTFY_PASSWORD=${password}`,
    'ntfy',
    'ntfy',
    'user',
    'add',
    '--role=admin',
    '--ignore-exists',
    'alex',
  ]);
  const output = await engine(['exec', 'ntfy', 'sh', '-c', 'ntfy token add alex 2>&1']);
  const token = output.match(/tk_[a-z0-9]+/)?.[0];
  if (!token) throw new Error(`ntfy gave no token: ${output}`);
  const headers = { authorization: `Bearer ${token}` };
  await call(`${url}/home`, {
    headers: { ...headers, title: 'Disk almost full', priority: '4', tags: 'warning' },
    body: 'nas: 91% used',
  });
  await call(`${url}/home`, { headers: { ...headers, title: 'Update ready' }, body: 'Jellyfin 12.4' });
  return { ...addressesOf(8084), username: 'alex', password, token, topic: 'home' };
};

export const setUpLinkding: SetUp = async (secrets) => {
  const url = await ready(9091, '/health');
  const password = secrets.LINKDING_PASSWORD;
  const script = [
    'from django.contrib.auth.models import User',
    'from bookmarks.models import ApiToken',
    "token = ApiToken.objects.filter(name='labstead').first() or ApiToken.objects.create(user=User.objects.get(username='alex'), name='labstead')",
    "print('key=' + token.key)",
  ].join('\n');
  const output = await engine(['exec', '-i', 'linkding', 'python', 'manage.py', 'shell'], { input: script });
  const token = output.match(/key=(\w+)/)?.[1];
  if (!token) throw new Error(`linkding gave no token: ${output.slice(-200)}`);
  for (const address of ['https://jellyfin.org', 'https://docs.docker.com', 'https://peach.blender.org']) {
    await call(`${url}/api/bookmarks/`, {
      headers: { authorization: `Token ${token}` },
      json: { url: address, title: new URL(address).hostname, tag_names: ['lab'] },
    });
  }
  return { ...addressesOf(9091), username: 'alex', password, token };
};

export const setUpPaperless: SetUp = async (secrets) => {
  const url = await ready(8010, '/accounts/login/', [200], 420);
  const password = secrets.PAPERLESS_PASSWORD;
  const { token } = (await call(`${url}/api/token/`, { json: { username: 'alex', password } })).json;
  for (const [title, text] of [
    ['Energy bill December', 'Energy bill. Total 84.20 euro.'],
    ['Bike insurance', 'Insurance for one city bike.'],
    ['Router manual', 'How to reset the router.'],
  ]) {
    const body = new FormData();
    body.set('title', title);
    body.set('document', new Blob([text], { type: 'text/plain' }), `${title}.txt`);
    await call(`${url}/api/documents/post_document/`, {
      headers: { authorization: `Token ${token}` },
      method: 'POST',
      body,
    });
  }
  return { ...addressesOf(8010), username: 'alex', password, token };
};

export const setUpNextcloud: SetUp = async (secrets) => {
  const url = await ready(8087, '/status.php', [200], 420);
  await waitFor('Nextcloud installation', 420, async () => (await call(`${url}/status.php`)).json?.installed);
  const password = secrets.NEXTCLOUD_PASSWORD;
  const output = await engine([
    'exec',
    '-u',
    'www-data',
    '-e',
    `NC_PASS=${password}`,
    'nextcloud',
    'php',
    'occ',
    'user:auth-tokens:add',
    '--password-from-env',
    'alex',
  ]);
  const appPassword = output.trim().split('\n').at(-1)!.trim();
  const headers = { authorization: `Basic ${Buffer.from(`alex:${appPassword}`).toString('base64')}` };
  await call(`${url}/remote.php/dav/files/alex/Notes.md`, {
    headers,
    method: 'PUT',
    body: '# Notes\n\nPaint the shed.\n',
  });
  return { ...addressesOf(8087), username: 'alex', password, appPassword };
};

export const setUpNginxProxyManager: SetUp = async (secrets) => {
  const url = await ready(81, '/api/');
  const identity = 'alex@example.com';
  const login = await waitFor(
    'Nginx Proxy Manager sign-in',
    90,
    async () => (await call(`${url}/api/tokens`, { json: { identity, secret: secrets.NPM_PASSWORD } })).json,
  );
  const headers = { authorization: `Bearer ${login.token}` };
  if ((await call(`${url}/api/nginx/proxy-hosts`, { headers })).json.length === 0) {
    for (const [domain, port] of [
      ['media.example.com', 8096],
      ['cloud.example.com', 8087],
    ] as const) {
      await call(`${url}/api/nginx/proxy-hosts`, {
        headers,
        json: {
          domain_names: [domain],
          forward_scheme: 'http',
          forward_host: '10.77.0.10',
          forward_port: port,
          access_list_id: 0,
          certificate_id: 0,
          meta: {},
          advanced_config: '',
          locations: [],
          block_exploits: true,
          caching_enabled: false,
          allow_websocket_upgrade: true,
          http2_support: false,
          hsts_enabled: false,
          hsts_subdomains: false,
          ssl_forced: false,
        },
      });
    }
  }
  return { ...addressesOf(81), username: identity, password: secrets.NPM_PASSWORD };
};
