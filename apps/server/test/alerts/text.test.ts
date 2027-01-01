import { disk, type Item, pool } from '@labstead/sdk';
import { expect, test } from 'vitest';
import { fill } from '../../src/alerts/text.ts';

const units = { temperature: 'celsius', currency: '€' } as never;
const named = (name: string) => ({ kind: 'disk', id: 'one', name }) as unknown as Item;

test('says the word of a kind only once', () => {
  const title = (template: string, name: string) => fill(template, disk, named(name), units);
  expect(title('Disk {name}', 'sda')).toBe('Disk sda');
  expect(title('Disk {name}', 'Disk 2')).toBe('Disk 2');
  expect(title('Disk {name}', 'Diskette')).toBe('Disk Diskette');
  expect(title('Temperature of disk {name}', 'Disk 2')).toBe('Temperature of disk Disk 2');
  expect(fill('Pool {name}', pool, named('Storage pool 1'), units)).toBe('Storage pool 1');
});
