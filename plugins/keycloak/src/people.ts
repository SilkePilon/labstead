import type { Any } from '../../_media/api.ts';
import { withoutTwoStep } from '../../_signin/tally.ts';
import { admin, readAll } from './api.ts';

const MOST_PAGES = 20;
const PROGRAM = 'service-account-';
const MOST_ASKED = 200;
const secondSteps = new Set(['otp', 'webauthn', 'webauthn-passwordless']);

interface User {
  id: string;
  username: string;
  totp?: boolean;
  access?: { manage?: boolean };
}

async function hasSecondStep(lab: Any, { id, totp }: User): Promise<boolean> {
  if (totp) return true;
  const found = await lab.get<{ type: string }[]>(admin(lab, `/users/${id}/credentials`));
  return found.some(({ type }) => secondSteps.has(type));
}

export async function readPeople(lab: Any) {
  const query = { enabled: true, briefRepresentation: false };
  const all = await readAll<User>(lab, '/users', query, MOST_PAGES);
  const users = all.filter(({ username }) => !username.startsWith(PROGRAM));
  if (users.length > MOST_ASKED) return { users: users.length };
  const safe = await Promise.all(users.map((user) => hasSecondStep(lab, user)));
  return { users: users.length, ...withoutTwoStep(users.filter((_, at) => !safe[at]).map(({ username }) => username)) };
}

export async function mayManage(lab: Any): Promise<boolean> {
  const [first] = await lab.get<User[]>(admin(lab, '/users'), { query: { max: 1, briefRepresentation: false } });
  return first?.access?.manage ?? false;
}

export async function setEnabled(lab: Any, username: string, enabled: boolean): Promise<void> {
  const [found] = await lab.get<User[]>(admin(lab, '/users'), { query: { username, exact: true } });
  if (!found) throw new Error(`There is no user ${username}`);
  await lab.put(admin(lab, `/users/${found.id}`), { enabled });
  lab.refresh('people');
}
