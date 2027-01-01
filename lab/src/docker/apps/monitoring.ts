import { call } from '../../http.ts';
import { addresses } from '../../network.ts';
import { addressesOf, ready, runScript, type SetUp } from './context.ts';

export const setUpUptimeKuma: SetUp = async (secrets) => {
  await ready(3001, '/', [200, 302]);
  const password = secrets.UPTIME_KUMA_PASSWORD;
  const made = await runScript('uptime-kuma', 'uptime-kuma.cjs', { password, address: addresses.docker });
  return { ...addressesOf(3001), username: 'alex', password, ...made };
};

export const setUpGrafana: SetUp = async (secrets) => {
  const url = await ready(3000, '/api/health');
  const password = secrets.GRAFANA_PASSWORD;
  const headers = { authorization: `Basic ${Buffer.from(`alex:${password}`).toString('base64')}` };
  const name = `labstead-${Date.now()}`;
  const account = (await call(`${url}/api/serviceaccounts`, { headers, json: { name, role: 'Admin' } })).json;
  const token = (await call(`${url}/api/serviceaccounts/${account.id}/tokens`, { headers, json: { name } })).json;
  return { ...addressesOf(3000), username: 'alex', password, token: token.key };
};
