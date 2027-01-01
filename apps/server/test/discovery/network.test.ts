import { describe, expect, it } from 'vitest';
import { readAnswers, writeQuestion } from '../../src/discovery/network/dns.ts';
import { joinAnswers } from '../../src/discovery/network/listen.ts';
import { findNets, hostsOf } from '../../src/discovery/network/subnets.ts';
import { sweep } from '../../src/discovery/network/sweep.ts';
import { around, films, rulesOf } from './home.ts';

const label = (text: string) => [text.length, ...Buffer.from(text)];
const name = (text: string) => [...text.split('.').flatMap(label), 0];
const record = (owner: number[], type: number, data: number[]) => [
  ...owner,
  0,
  type,
  0,
  1,
  0,
  0,
  0,
  120,
  data.length >> 8,
  data.length & 255,
  ...data,
];

describe('Networks', () => {
  it('searches the home network and never the one of the containers', () => {
    expect(findNets(around(), ['192.0.2.11', '192.168.1.20', '172.18.0.1', '10.42.0.3'])).toEqual(['192.168.1']);
    expect(findNets(around({ container: false, nets: [{ address: '10.0.0.5', cidr: '', mac: '' }] }), [])).toEqual([
      '10.0.0',
    ]);
    expect(hostsOf('192.168.1', new Set(['192.168.1.1']))).toHaveLength(253);
  });
  const many = { ...films, finds: { ...(films.finds as object), ports: [8097, 8098, 8099, 8100] } };
  it('only asks machines that are awake, on the ports of the plugins', async () => {
    const knocks: string[] = [];
    const found: string[] = [];
    await sweep({
      hosts: ['192.168.1.2', '192.168.1.3'],
      rules: rulesOf(many),
      signal: new AbortController().signal,
      progress() {},
      found: ({ host, rules }) => void found.push(`${rules.entry.id} ${host}`),
      async knock(host, port) {
        knocks.push(`${host}:${port}`);
        if (host.endsWith('.3')) return 'silent';
        return port === 8096 ? 'open' : 'closed';
      },
      reach: async ([spot]) => ({ address: `http://${spot!.host}:${spot!.port}`, spot: spot! }),
    });
    expect(found).toEqual(['films 192.168.1.2']);
    expect(knocks).toContain('192.168.1.2:8096');
    expect(knocks).not.toContain('192.168.1.3:8096');
  });
  it('asks every machine when there are only a few ports, because a machine can be open on nothing else', async () => {
    const found: string[] = [];
    await sweep({
      hosts: ['192.168.1.4'],
      rules: rulesOf(films),
      signal: new AbortController().signal,
      progress() {},
      found: ({ host }) => void found.push(host),
      knock: async (_, port) => (port === 8096 ? 'open' : 'silent'),
      reach: async ([spot]) => ({ address: `http://${spot!.host}:${spot!.port}`, spot: spot! }),
    });
    expect(found).toEqual(['192.168.1.4']);
  });
  it('stops when it is told to', async () => {
    const stopper = new AbortController();
    stopper.abort();
    let knocks = 0;
    await sweep({
      hosts: ['192.168.1.2'],
      rules: rulesOf(films),
      signal: stopper.signal,
      progress() {},
      found() {},
      knock: async () => {
        knocks++;
        return 'open';
      },
    });
    expect(knocks).toBe(0);
  });
});

describe('Announcements', () => {
  const service = '_films._tcp.local';
  const message = new Uint8Array([
    ...[0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 3],
    ...record(name(service), 12, [...label('Living room'), 0xc0, 12]),
    ...record([...label('Living room'), 0xc0, 12], 33, [0, 0, 0, 0, 0x1f, 0xa0, ...name('box.local')]),
    ...record(name('box.local'), 1, [192, 168, 1, 9]),
    ...record(name('x.local'), 16, [...label('path=/web')]),
  ]);
  it('reads name, address and port with compressed names', () => {
    const answers = readAnswers(message);
    expect(answers).toHaveLength(4);
    expect(answers[3]!.data.words).toEqual({ path: '/web' });
    expect(joinAnswers(answers, '192.168.1.1', ['_films._tcp'])).toEqual([
      { service: '_films._tcp', host: '192.168.1.9', port: 8096, name: 'Living room' },
    ]);
  });
  it('survives damaged messages', () => {
    for (let length = 0; length < message.length; length += 7)
      expect(() => readAnswers(message.slice(0, length))).not.toThrow();
  });
  it('asks for every service', () => {
    const question = writeQuestion(['_a._tcp.local', '_b._tcp.local']);
    expect(question[5]).toBe(2);
    expect(Buffer.from(question).toString('latin1')).toContain('_b');
  });
});
