import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { RawJson } from '@labstead/sandbox';
import { HttpError } from '@labstead/sdk/runtime';
import { expect, test } from 'vitest';
import { createBuilder } from '../src/build/index.ts';
import type { Network } from '../src/stage/network.ts';
import { openStage } from '../src/stage/stage.ts';
import { chunks, fault, fixture, openPlugin, reply, series } from '../src/test/index.ts';
import { RecordingNetwork } from '../src/test/recorder.ts';
import { Redactor } from '../src/test/redact.ts';

const pool = new URL('./plugins/pool', import.meta.url);
const status = { version: '2.1.0', fahrenheit: 82.4 };

test('collects items from recorded answers', async () => {
  await using plugin = await openPlugin(pool, { answers: { 'GET /status': status } });
  expect(await plugin.test()).toEqual({ version: '2.1.0' });
  expect((await plugin.collect()).heater).toMatchObject([{ id: 'pool', name: 'Pool', water: 28, kind: 'heater' }]);
});

test('tells which request an action sent', async () => {
  await using plugin = await openPlugin(pool, { answers: { 'GET /status': status, 'POST /heater': { on: true } } });
  await plugin.collect();
  expect((await plugin.act('heat', 'pool')).result).toEqual({ on: true });
  expect(plugin.changes).toMatchObject([{ method: 'POST', path: '/heater', body: { on: true } }]);
  await expect(plugin.act('heat', 'sauna')).rejects.toThrow('There is no heater "sauna"');
});

test('shows failures as the real host does', async () => {
  await using plugin = await openPlugin(pool, { answers: { 'GET /status': reply(401, 'No') } });
  await expect(plugin.test()).rejects.toMatchObject({ code: 'login' });
  plugin.break('timeout');
  await expect(plugin.collect()).rejects.toMatchObject({ code: 'timeout' });
  plugin.break(undefined);
  plugin.answer('GET /status', fault('refused'));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'refused' });
  plugin.answer('GET /status', series(reply(503), status));
  await expect(plugin.test()).rejects.toMatchObject({ code: 'service' });
  expect(await plugin.test()).toEqual({ version: '2.1.0' });
});

test('complains about items that do not fit', async () => {
  await using plugin = await openPlugin(pool, { answers: { 'GET /status': { fahrenheit: 'warm' } } });
  await expect(plugin.collect()).rejects.toThrow('heater.pool.water: The value is missing');
});

test('names the request without an answer', async () => {
  await using plugin = await openPlugin(pool, { answers: { 'GET /state': status } });
  await expect(plugin.test()).rejects.toThrow('GET /status');
});

test('removes secrets, addresses, names and serial numbers', () => {
  const redactor = new Redactor({ secrets: ['k3y-of-service'], hosts: ['nas.fritz.box'], names: ['Morticia'] });
  const clean = redactor.value({
    url: 'http://nas.fritz.box:8096/?key=k3y-of-service',
    ips: ['10.20.30.40', '10.20.30.41', '10.20.30.40', '127.0.0.1', '0.0.0.0'],
    mac: 'de:ad:be:ef:12:34',
    SerialNumber: 'WD-AB1234',
    UserName: 'gomez',
    mail: 'gomez@addams.net',
    title: 'Library of Morticia',
    Env: ['DB_PASSWORD=hunter22', 'TZ=Europe/Amsterdam'],
    settings: [
      { name: 'apiToken', value: 'abc' },
      { name: 'port', value: '80' },
    ],
    version: '10.11.5',
    latitude: 52.1,
  }) as Record<string, unknown>;
  const text = JSON.stringify(clean);
  for (const word of [
    'fritz',
    'k3y',
    '10.20',
    'de:ad',
    'AB1234',
    'gomez',
    'addams',
    'Morticia',
    'hunter22',
    'abc',
    '52.1',
  ]) {
    expect(text).not.toContain(word);
  }
  const ips = clean.ips as string[];
  expect(ips[0]).toBe(ips[2]);
  expect(ips[0]).not.toBe(ips[1]);
  expect(ips.slice(3)).toEqual(['127.0.0.1', '0.0.0.0']);
  expect(clean).toMatchObject({
    version: '10.11.5',
    url: 'http://service.example:8096/?key=secret',
    settings: [{ value: 'secret' }, { value: '80' }],
  });
  expect(clean.Env).toEqual(['DB_PASSWORD=secret', 'TZ=Europe/Amsterdam']);
});

test('leaves what is already clean as it is', () => {
  const answer = {
    address: '10.20.30.40',
    mac: 'de:ad:be:ef:12:34',
    six: 'fd12:3456:789a::1',
    mail: 'gomez@addams.net',
    text: 'see 2a02:1234::5',
  };
  const clean = JSON.stringify(new Redactor().value(answer));
  expect(new Redactor().text(clean)).toBe(clean);
  expect(new Redactor().text('02:42:ac:11:00:02')).not.toContain('02:42');
});

test('replaces the names of machines everywhere', () => {
  const redactor = new Redactor();
  const answer = {
    Hostname: 'wednesday',
    nodes: [{ NodeName: 'pugsley.lan' }],
    text: 'wednesday and pugsley.lan',
    id: 'wednesdays',
  };
  redactor.learn(answer);
  expect(redactor.value(answer)).toEqual({
    Hostname: 'host-1',
    nodes: [{ NodeName: 'host-2' }],
    text: 'host-1 and host-2',
    id: 'wednesdays',
  });
});

test('records answers that can be played again', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'labstead-record-'));
  const builder = createBuilder();
  const built = await builder.build(pool.pathname);
  await builder.close();
  let asked = 0;
  const real: Network = {
    ask: async ({ args }) => {
      if (args[0] === '/status') return new RawJson(JSON.stringify({ ...status, host: '10.20.30.40', turn: ++asked }));
      throw new HttpError(403, undefined, 'Forbidden for 10.20.30.40');
    },
    close: () => {},
  };
  const recorder = new RecordingNetwork(real, new Redactor());
  const stage = await openStage({ built, network: recorder });
  await stage.test();
  await stage.collectAll();
  await expect(stage.act('heat', 'pool')).rejects.toMatchObject({ code: 'denied' });
  await stage.close();
  const path = join(folder, 'fixtures/pool.json');
  await recorder.save(path, 'Pool');
  expect(await readFile(path, 'utf8')).not.toContain('10.20');

  await using plugin = await openPlugin(pool, { answers: await fixture(path) });
  expect(await plugin.test()).toEqual({ version: '2.1.0' });
  expect((await plugin.collect()).heater).toHaveLength(1);
  await expect(plugin.act('heat', 'pool')).rejects.toMatchObject({ code: 'denied' });
  await rm(folder, { recursive: true });
});

test('records the same request at the same time once', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'labstead-record-'));
  const answers = [{ id: 1 }, { id: 1 }, { id: 2 }];
  const waiting: (() => void)[] = [];
  const real: Network = {
    ask: () => new Promise((resolve) => waiting.push(() => resolve(answers.shift()!))),
    close: () => {},
  };
  const recorder = new RecordingNetwork(real, new Redactor());
  const ask = () => recorder.ask({ name: 'http.get', args: ['/status'] } as never, {} as never);
  const asked = [ask(), ask(), ask()];
  for (const go of waiting.reverse()) go();
  await Promise.all(asked);
  const path = join(folder, 'same.json');
  await recorder.save(path, 'Same');
  const { calls } = JSON.parse(await readFile(path, 'utf8'));
  expect(Object.values(calls)).toEqual([{ $list: [{ id: 2 }, { id: 1 }] }]);
  await rm(folder, { recursive: true });
});

test('plays streams and raw answers', async () => {
  const answers = {
    'GET /log?follow=true': chunks('one\ntw', 'o\nthree'),
    'GET /events': chunks({ event: 'heat', data: '1' }),
  };
  await using plugin = await openPlugin(new URL('./plugins/talker', import.meta.url), { answers });
  await plugin.collect();
  expect((await plugin.lines('app', 'talker')).map(({ text }) => text)).toEqual(['one', 'two', 'three']);
  await plugin.call('watch');
  expect(plugin.published).toMatchObject([{ app: [{ id: 'talker', name: 'heat 1' }] }]);
});

test('an action on several kinds finds the right item', async () => {
  const answers = { 'GET /log?follow=true': chunks('') };
  await using plugin = await openPlugin(new URL('./plugins/talker', import.meta.url), { answers });
  await plugin.collect();
  expect((await plugin.act('restart', 'talker-1')).result).toBe('part');
  expect((await plugin.act('restart', 'app:talker')).result).toBe('app');
  await expect(plugin.act('restart', 'talker')).rejects.toThrow('"talker" is a app or part');
  await expect(plugin.act('restart', 'nobody')).rejects.toThrow('There is no app "nobody"');
});
