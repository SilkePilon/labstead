import type { Account, CallInput } from '@labstead/protocol';
import { useEffect } from 'react';
import { faultOf, run } from '../live/call';
import { serverNow } from '../live/time';
import { signal } from '../state/signal';

interface Link {
  text: string;
  invite: boolean;
  until: number;
}
export const book = signal<{ list: readonly Account[] | null; fault: string; links: Record<string, Link> }>({
  list: null,
  fault: '',
  links: {},
});
const EVERY = 10_000;
const pending = new Map<string, number>();

export async function load() {
  try {
    const list = await run('access.list', {});
    const before = book.get().list;
    book.set({
      list: list.map((one) => (pending.has(one.id) ? (before?.find(({ id }) => id === one.id) ?? one) : one)),
      fault: '',
    });
  } catch (error) {
    book.set({ fault: faultOf(error) });
  }
}
const put = (next: Account) =>
  book.set(({ list }) => ({
    list: list?.some(({ id }) => id === next.id)
      ? list.map((one) => (one.id === next.id ? next : one))
      : [...(list ?? []), next],
  }));
export function welcome(account: Account, link?: { text: string; until: number }) {
  put(account);
  if (!link) return;
  const own = { ...link, invite: Boolean(account.invited) };
  book.set(({ links }) => ({ links: { ...links, [account.id]: own } }));
}
export const linkOf = (account: Account) => {
  const link = book.get().links[account.id];
  return link && link.invite === Boolean(account.invited) && link.until > serverNow() ? link.text : undefined;
};
export const dropLogins = () =>
  book.set(({ links }) => ({ links: Object.fromEntries(Object.entries(links).filter(([, { invite }]) => invite)) }));

type Change = Omit<CallInput<'access.save'>, 'id'>;
export async function change(account: Account, next: Change) {
  const { id } = account;
  const shown = book.get().list?.find((one) => one.id === id) ?? account;
  pending.set(id, (pending.get(id) ?? 0) + 1);
  put({ ...shown, ...(next.level && { marks: {} }), ...next });
  let saved: Account | null = null;
  try {
    saved = await run('access.save', { id, ...next });
    book.set({ fault: '' });
  } catch (error) {
    book.set({ fault: faultOf(error) });
  }
  const left = pending.get(id)! - 1;
  if (left) return void pending.set(id, left);
  pending.delete(id);
  if (saved) put(saved);
  else await load();
}
export async function remove(id: string) {
  const fault = await run('access.remove', { id }).then(() => '', faultOf);
  await load();
  if (fault) book.set({ fault });
}

export function useAccounts(may: boolean) {
  const { list, fault } = book.use((now) => now);
  useEffect(() => {
    if (!may) return;
    void load();
    const timer = setInterval(() => document.visibilityState === 'visible' && void load(), EVERY);
    return () => clearInterval(timer);
  }, [may]);
  return { list, fault };
}
