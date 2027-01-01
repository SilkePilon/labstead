import type { Any } from '../../_media/api.ts';
import { withoutTwoStep } from '../../_signin/tally.ts';
import { api, type Person, readAll } from './api.ts';

const secondSteps = ['totp', 'webauthn', 'duo', 'sms', 'email'];
const people = new Set(['internal', 'external']);

interface Device {
  user?: { pk: number };
}

export async function readPeople(lab: Any) {
  const [users, ...devices] = await Promise.all([
    readAll<Person>(lab, 'core/users/', { is_active: true, include_groups: false, include_roles: false }),
    ...secondSteps.map((step) => readAll<Device>(lab, `authenticators/admin/${step}/`)),
  ]);
  const safe = new Set(devices.flat().map(({ user }) => user?.pk));
  const active = users.filter(({ type }) => people.has(type ?? 'internal'));
  const names = active.filter(({ pk }) => !safe.has(pk)).map(({ username }) => username);
  return { users: active.length, ...withoutTwoStep(names) };
}

export async function setActive(lab: Any, name: string, isActive: boolean): Promise<void> {
  const { results } = await lab.get(api('core/users/'), { query: { username: name } });
  const [found] = results as Person[];
  if (!found) throw new Error(`There is no user ${name}`);
  await lab.patch(api(`core/users/${found.pk}/`), { is_active: isActive });
  lab.refresh('people');
}
