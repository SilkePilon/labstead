import { answers, call } from '../../http.ts';
import { waitFor } from '../../wait.ts';
import { localUrl } from '../host.ts';
import { addressesOf, ready, type SetUp } from './context.ts';

export const setUpPihole: SetUp = async (secrets) => {
  const url = await ready(8081, '/admin/login');
  const password = secrets.PIHOLE_PASSWORD;
  const login = await waitFor(
    'Pi-hole sign-in',
    60,
    async () => (await call(`${url}/api/auth`, { json: { password } })).json.session,
  );
  await call(`${url}/api/auth`, { method: 'DELETE', headers: { 'x-ftl-sid': login.sid } });
  return { ...addressesOf(8081), password, dnsPort: 20053 };
};

export const setUpAdguard: SetUp = async (secrets) => {
  const url = localUrl(3002);
  const password = secrets.ADGUARD_PASSWORD;
  await waitFor('AdGuard Home', 120, () => answers(`${url}/control/status`, [200, 302, 401, 403]));
  const headers = { authorization: `Basic ${Buffer.from(`alex:${password}`).toString('base64')}` };
  const signedIn = () => call(`${url}/control/status`, { headers, accept: [302, 401, 403] });
  if ((await signedIn()).status !== 200) {
    await call(`${url}/control/install/configure`, {
      json: { web: { ip: '0.0.0.0', port: 3000 }, dns: { ip: '0.0.0.0', port: 53 }, username: 'alex', password },
    });
    await waitFor('AdGuard Home sign-in', 60, async () => (await signedIn()).status === 200);
  }
  return { ...addressesOf(3002), username: 'alex', password };
};
