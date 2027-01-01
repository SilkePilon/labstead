import { expect, test } from 'vitest';
import { Groups, joinManaged, joinProxies } from '../src/read/groups.ts';
import type { Unit } from '../src/read/units.ts';

const unit = (name: string, image: string, labels: Record<string, string> = {}) =>
  ({
    key: `StatefulSet/tailscale/${name}`,
    name,
    space: 'tailscale',
    labels,
    podLabels: {},
    images: [{ name, image }],
  }) as unknown as Unit;
const proxy = (name: string) => unit(name, 'tailscale/tailscale:v1.96', { 'tailscale.com/managed': 'true' });

test('the proxies of the Tailscale operator belong to the operator', () => {
  const groups = new Groups();
  for (const one of [proxy('ts-films'), unit('operator', 'tailscale/k8s-operator:v1.96'), proxy('ts-docs')])
    groups.add(one.space, one.name, one);
  joinProxies(groups);
  expect([...groups.all.values()].map(({ base, units }) => [base, units.length])).toEqual([['operator', 3]]);
});
test('without an operator they are one app', () => {
  const groups = new Groups();
  for (const one of [proxy('ts-films'), proxy('ts-docs')]) groups.add(one.space, one.name, one);
  joinProxies(groups);
  expect([...groups.all.values()].map(({ name, units }) => [name, units.length])).toEqual([['Tailscale', 2]]);
});
test('what an app starts by itself belongs to that app', () => {
  const groups = new Groups();
  const by = (name: string, manager: string, space = 'storage') => ({
    ...unit(name, 'example/tool:1', { 'longhorn.io/managed-by': manager }),
    space,
  });
  const manager = { ...unit('longhorn-manager', 'example/manager:1'), space: 'storage' };
  const own = {
    ...unit('docs', 'example/docs:1', { 'app.kubernetes.io/managed-by': 'longhorn-manager' }),
    space: 'storage',
  };
  groups.add('storage', 'longhorn', manager);
  for (const one of [by('csi-attacher', 'longhorn-manager'), by('instance-manager-0db3', 'longhorn-manager'), own])
    groups.add(one.space, one.name, one);
  groups.add('other', 'csi-attacher', by('csi-attacher', 'longhorn-manager', 'other'));
  joinManaged(groups);
  expect([...groups.all.values()].map(({ id, units }) => [id, units.length])).toEqual([
    ['storage/longhorn', 3],
    ['storage/docs', 1],
    ['other/csi-attacher', 1],
  ]);
});
