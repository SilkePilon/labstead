import { statSync } from 'node:fs';
import { connect } from 'node:net';
import type { Lack } from '@labstead/sdk';
import type { Around } from '../around.ts';

export interface SocketSight {
  path: string;
  state: 'answers' | Extract<Lack, 'missing' | 'denied' | 'closed' | 'selinux' | 'userns'>;
  group?: number;
}

export const fillPath = (path: string, variables: NodeJS.ProcessEnv = process.env): string | undefined => {
  let lacking = false;
  const filled = path.replace(/\$\{?(\w+)\}?/g, (_all, name: string) => {
    const value = variables[name];
    if (!value) lacking = true;
    return value ?? '';
  });
  return lacking ? undefined : filled.replace(/^unix:\/\//, '');
};

const opens = (path: string): Promise<string | null> =>
  new Promise((resolve) => {
    const socket = connect({ path });
    const finish = (code: string | null) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(code);
    };
    const timer = setTimeout(() => finish('ETIMEDOUT'), 2000);
    socket
      .on('connect', () => finish(null))
      .on('error', (error: NodeJS.ErrnoException) => finish(error.code ?? 'ERROR'));
  });

export async function lookAt(path: string, around: Around): Promise<SocketSight> {
  let group: number | undefined;
  try {
    const seen = statSync(path);
    if (!seen.isSocket()) return { path, state: 'missing' };
    group = seen.gid;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EACCES') return { path, state: 'missing' };
  }
  const code = await opens(path);
  const more = group === undefined ? {} : { group };
  if (code === null) return { path, state: 'answers', ...more };
  if (code !== 'EACCES' && code !== 'EPERM') return { path, state: 'closed', ...more };
  const belongs = group !== undefined && (around.user === 0 || around.groups.includes(group));
  const state = around.mapped ? 'userns' : belongs && around.guarded ? 'selinux' : 'denied';
  return { path, state, ...more };
}

const rank: SocketSight['state'][] = ['answers', 'denied', 'selinux', 'userns', 'closed', 'missing'];
export const bestOf = (sights: SocketSight[]): SocketSight | undefined =>
  [...sights].sort((a, b) => rank.indexOf(a.state) - rank.indexOf(b.state))[0];
