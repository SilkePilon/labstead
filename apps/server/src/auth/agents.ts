import { randomBytes } from 'node:crypto';
import type { Account, AgentRequest } from '@labstead/protocol';
import type { Marks } from '../access/levels.ts';
import type { Foundation } from '../foundation.ts';
import { Problem } from '../problem.ts';
import { hashToken } from './codes.ts';

const PREFIX = 'plt_';
const WAIT = 10 * 60_000;
interface Choice {
  client: string;
  level: string;
  marks: Marks;
  apps: string[] | null;
  until: number;
}
const logos: [RegExp, string][] = [
  [/claude/i, 'claude'],
  [/codex|openai|chatgpt/i, 'openai'],
  [/gemini|antigravity/i, 'gemini'],
];
export const logoFor = (name: string) => logos.find(([pattern]) => pattern.test(name))?.[1] ?? null;

export const createAgents = (core: Foundation) => {
  const { db, access } = core;
  const choices = new Map<string, Choice>();

  const clientOf = (query: string) => {
    const client = new URLSearchParams(query.replace(/^\?/, '')).get('client_id');
    const row =
      client &&
      db.get<{ name: string | null; redirectUris: string }>(
        'SELECT name, redirectUris FROM auth_oauth_clients WHERE clientId = ?',
        client,
      );
    if (!client || !row)
      throw new Problem(404, 'agent', 'This request is not known anymore. Start the sign-in again from the agent');
    const [address = ''] = JSON.parse(row.redirectUris) as string[];
    return {
      client,
      name: row.name || 'New agent',
      address: URL.canParse(address) ? new URL(address).host || address : address,
    };
  };
  const accountOf = (client: string, user: string) => {
    const id = db.get<{ account: string }>(
      'SELECT account FROM auth_agents WHERE client = ? AND user = ?',
      client,
      user,
    )?.account;
    return id ? access.store.get(id) : undefined;
  };
  return {
    create(input: { name: string; client: string; level: string; marks?: Marks; apps?: string[] | null }): {
      account: Account;
      token: string;
    } {
      const token = PREFIX + randomBytes(32).toString('base64url');
      const id = `agent-${randomBytes(6).toString('hex')}`;
      const { client, ...rest } = input;
      const account = access.add({ ...rest, id, kind: 'agent', logo: logoFor(client) ?? logoFor(input.name) });
      db.run('INSERT INTO auth_tokens (hash, account, added) VALUES (?, ?, ?)', hashToken(token), id, Date.now());
      return { account: access.show(access.store.get(account.id)!), token };
    },
    token(text: string) {
      if (!text.startsWith(PREFIX)) return null;
      return (
        db.get<{ account: string }>('SELECT account FROM auth_tokens WHERE hash = ?', hashToken(text))?.account ?? null
      );
    },
    isToken: (text: string) => text.startsWith(PREFIX),
    expect(user: string, choice: Omit<Choice, 'until'>) {
      const until = Date.now() + WAIT;
      choices.set(user, { ...choice, until });
      return until;
    },
    request(query: string, user: string): AgentRequest {
      const { client, name, address } = clientOf(query);
      const known = accountOf(client, user);
      const waiting = choices.get(user);
      const choice = waiting && waiting.until > Date.now() ? waiting : null;
      const account = known ? access.show(known) : null;
      return {
        client,
        name: account?.name ?? name,
        address,
        known: account,
        level: account?.level ?? choice?.level ?? 'read',
        marks: account?.marks ?? choice?.marks ?? {},
        apps: account?.apps ?? choice?.apps ?? null,
      };
    },
    approve(
      query: string,
      user: string,
      input: { name?: string; level?: string; marks?: Marks; apps?: string[] | null },
    ): Account {
      const { client, name } = clientOf(query);
      const known = accountOf(client, user);
      choices.delete(user);
      if (known) return access.change(known.id, { ...input, paused: false });
      const id = `agent-${randomBytes(6).toString('hex')}`;
      const account = access.add({ name: name.slice(0, 40), ...input, id, kind: 'agent', logo: logoFor(name) });
      db.run('INSERT INTO auth_agents (client, user, account) VALUES (?, ?, ?)', client, user, id);
      return account;
    },
    accountOf: (client: string, user: string) => accountOf(client, user)?.id ?? null,
    remove(id: string) {
      db.batch(() => {
        db.run('DELETE FROM auth_tokens WHERE account = ?', id);
        for (const { client, user } of db.all<{ client: string; user: string }>(
          'SELECT client, user FROM auth_agents WHERE account = ?',
          id,
        )) {
          for (const table of ['auth_oauth_access_tokens', 'auth_oauth_refresh_tokens', 'auth_oauth_consents'])
            db.run(`DELETE FROM ${table} WHERE clientId = ? AND userId = ?`, client, user);
        }
        db.run('DELETE FROM auth_agents WHERE account = ?', id);
      });
    },
    tidy(now = Date.now()) {
      db.run(
        'DELETE FROM auth_oauth_clients WHERE createdAt < ? AND clientId NOT IN (SELECT client FROM auth_agents)',
        new Date(now - 86_400_000).toISOString(),
      );
    },
  };
};
export type Agents = ReturnType<typeof createAgents>;
