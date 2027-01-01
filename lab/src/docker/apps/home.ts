import { call } from '../../http.ts';
import { engine } from '../host.ts';
import { addressesOf, readLabFile, ready, type SetUp } from './context.ts';

function longLivedToken(url: string, accessToken: string): Promise<string> {
  return new Promise((done, fail) => {
    const socket = new WebSocket(`${url.replace('http', 'ws')}/api/websocket`);
    const timer = setTimeout(() => fail(new Error('Home Assistant gave no token')), 30_000);
    socket.onerror = () => fail(new Error('Home Assistant websocket failed'));
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(String(data));
      if (message.type === 'auth_required') socket.send(JSON.stringify({ type: 'auth', access_token: accessToken }));
      if (message.type === 'auth_invalid') fail(new Error(message.message));
      if (message.type === 'auth_ok')
        socket.send(
          JSON.stringify({
            id: 1,
            type: 'auth/long_lived_access_token',
            client_name: `Labstead ${Date.now()}`,
            lifespan: 3650,
          }),
        );
      if (message.type !== 'result') return;
      clearTimeout(timer);
      socket.close();
      if (message.success) done(message.result);
      else fail(new Error(message.error.message));
    };
  });
}

export const setUpHomeAssistant: SetUp = async (secrets) => {
  const url = await ready(8123, '/api/onboarding');
  const password = secrets.HOMEASSISTANT_PASSWORD;
  const clientId = `${url}/`;
  const { auth_code } = (
    await call(`${url}/api/onboarding/users`, {
      json: { client_id: clientId, name: 'Alex', username: 'alex', password, language: 'en' },
    })
  ).json;
  const tokens = (
    await call(`${url}/auth/token`, {
      form: { grant_type: 'authorization_code', code: auth_code, client_id: clientId },
    })
  ).json;
  const headers = { authorization: `Bearer ${tokens.access_token}` };
  const token = await longLivedToken(url, tokens.access_token);
  await call(`${url}/api/onboarding/core_config`, { method: 'POST', headers });
  await call(`${url}/api/onboarding/analytics`, { method: 'POST', headers });
  await call(`${url}/api/onboarding/integration`, { headers, json: { client_id: clientId, redirect_uri: clientId } });
  return { ...addressesOf(8123), username: 'alex', password, token };
};

export const setUpMosquitto: SetUp = async (secrets) => {
  const password = secrets.MQTT_PASSWORD;
  const topics = await readLabFile('zigbee.json');
  for (const [topic, payload] of Object.entries(topics)) {
    await engine(
      [
        'exec',
        '-i',
        'mosquitto',
        'mosquitto_pub',
        '-u',
        'alex',
        '-P',
        password,
        '-r',
        '-t',
        `zigbee2mqtt/${topic}`,
        '-s',
      ],
      { input: JSON.stringify(payload) },
    );
  }
  return { url: 'mqtt://127.0.0.1:21883', networkUrl: 'mqtt://10.77.0.10:1883', username: 'alex', password };
};
