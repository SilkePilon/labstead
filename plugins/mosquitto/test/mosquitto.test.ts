import { chunks, fault, openPlugin } from '@labstead/kit/test';
import { expect, it } from 'vitest';
import { appOf } from '../src/broker.ts';

const folder = new URL('..', import.meta.url);
const topics = [
  '$SYS/broker/version',
  '$SYS/broker/uptime',
  '$SYS/broker/clients/connected',
  '$SYS/broker/load/publish/received/1min',
];
const asked = `mqtt.subscribe ${topics.join(' ')}`;
const told = (...texts: string[]) =>
  chunks(...texts.map((text, place) => ({ topic: topics[place]!, text, retained: true })));
const open = (answer: unknown) =>
  openPlugin(folder, {
    answers: { [asked]: answer },
    fields: { address: 'mqtt://192.0.2.10', user: 'labstead', password: 'made-up' },
  });

it('shows the broker and its numbers', async () => {
  await using plugin = await open(told('mosquitto version 2.1.4', '3600 seconds', '12', '84.53'));
  expect(await plugin.test()).toEqual({ name: 'Mosquitto', version: '2.1.4' });
  const { app, stat } = await plugin.collect();
  expect(app).toMatchObject([{ state: 'running', version: '2.1.4', addresses: ['192.0.2.10:1883'] }]);
  expect(stat).toMatchObject([
    { id: 'clients', value: 12, unit: 'clients' },
    { id: 'messages', value: 84.53 },
  ]);
});

it('works with a broker that tells only a part', async () => {
  await using plugin = await open(told('mosquitto version 1.6.0'));
  const { stat } = await plugin.collect();
  expect(stat).toEqual([]);
});

it('asks for access when the broker tells nothing', async () => {
  await using plugin = await open(chunks());
  await expect(plugin.test()).rejects.toThrow('Let this user read $SYS/#');
});

it('shows that the broker is down', async () => {
  await using plugin = await open(told());
  plugin.break('refused');
  const { app } = await plugin.collect();
  expect(app).toMatchObject([{ state: 'down', problem: expect.any(String) }]);
});

it('explains a wrong password', async () => {
  await using plugin = await open(fault('login'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
});

it('reads the place from any form of the address', () => {
  expect(appOf({}, 'mqtts://alex@broker.example.com:8883/').addresses).toEqual(['broker.example.com:8883']);
  expect(appOf({}, '192.0.2.10').addresses).toEqual(['192.0.2.10:1883']);
});
