import { readFile } from 'node:fs/promises';
import { expect, test } from 'vitest';
import { disksOf, jobsOf, machineOf, poolsOf, volumesOf } from '../src/items.ts';
import { Reader } from '../src/reader.ts';

const text = await readFile(new URL('./fixtures/desktop.txt', import.meta.url), 'utf8');

function read(size = text.length) {
  const reader = new Reader('linux');
  for (let at = 0; at < text.length; at += size) reader.feed(text.slice(at, at + size));
  return reader;
}

test('reads a real Fedora machine from two rounds', () => {
  const machine = machineOf('desk', read().reading!);
  expect(machine).toMatchObject({
    id: 'desk',
    type: 'physical',
    shape: 'laptop',
    os: 'Fedora',
    osVersion: '45',
    arch: 'amd64',
    threads: 32,
    chip: '13th Gen Intel Core i9-13980HX',
    model: 'Example Computers Book 16',
    hostnames: ['desk'],
    macs: ['d8:43:ae:00:00:01'],
    ips: ['192.0.2.252', '198.51.100.7'],
    rebootNeeded: false,
  });
  expect(machine.cpu).toBeGreaterThan(0);
  expect(machine.cpu).toBeLessThanOrEqual(100);
  expect(machine.perThread).toHaveLength(32);
  expect(machine.memoryUsed).toBeLessThan(machine.memorySize!);
  expect(machine.temperature).toBeGreaterThan(20);
  expect(machine.diskSize).toBeCloseTo(1000e9, -10);
});

test('gives the same answer when the text arrives in small pieces', () => {
  expect(machineOf('desk', read(7).reading!)).toEqual(machineOf('desk', read().reading!));
});

test('counts a btrfs disk with two mounts once', () => {
  const { reading } = read();
  expect(reading!.storage.mounts).toHaveLength(1);
  expect(volumesOf('desk', reading!)).toEqual([]);
  expect(poolsOf('desk', reading!)).toEqual([]);
});

test('knows the disks with their temperature', () => {
  const disks = disksOf('desk', read().reading!, []);
  expect(disks.map(({ id, type, path }) => [id, type, path])).toEqual([
    ['0x00000001', 'card', '/dev/mmcblk0'],
    ['SERIAL0001', 'ssd', '/dev/nvme0n1'],
  ]);
  expect(disks[1]!.temperature).toBeGreaterThan(20);
  expect(disks[1]!.state).toBeUndefined();
});

test('hides the timers of the system until they are wanted', () => {
  const reader = read();
  const now = Date.UTC(2027, 0, 1);
  expect(jobsOf('desk', reader, false, now)).toEqual([]);
  const all = jobsOf('desk', reader, true, now);
  expect(all.find(({ name }) => name === 'fstrim')).toMatchObject({
    id: 'desk:fstrim.timer',
    machine: 'desk',
    enabled: true,
    schedule: 'Mon *-*-* 00:00:00',
  });
});
