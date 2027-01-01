import { HostError } from '@labstead/sdk';
import type { Any, Row } from '../_media/api.ts';

export const plainQuery = { v: '1.15.0', c: 'Labstead', f: 'json' };

const codes: Record<number, HostError['code']> = { 40: 'login', 41: 'login', 44: 'login', 50: 'denied', 70: 'missing' };

export async function rest(lab: Any, name: string, query: Row = {}): Promise<Row> {
  const answer = (await lab.get<Row | string>(`/rest/${name}`, { query })) as Row;
  const found = answer?.['subsonic-response'] as Row | undefined;
  if (!found) throw new HostError('answer');
  if (found.status === 'ok') return found;
  const { code, message } = found.error ?? {};
  const known = codes[Number(code)];
  throw known ? new HostError(known) : new HostError('service', message || undefined);
}

export async function testOf(lab: Any, name: string): Promise<{ version?: string; type?: string; isAdmin: boolean }> {
  const missing = () => new Error(`There is no ${name} at this address`);
  const found = await rest(lab, 'ping.view').catch((error: unknown) => {
    if (error instanceof HostError && ['missing', 'answer'].includes(error.code)) throw missing();
    throw error;
  });
  const { user } = await rest(lab, 'getUser.view', { username: lab.config.user }).catch(() => ({ user: undefined }));
  return {
    type: found.type,
    version: found.serverVersion ? String(found.serverVersion).replace(/ .*$/, '') : undefined,
    isAdmin: Boolean(user?.adminRole),
  };
}
