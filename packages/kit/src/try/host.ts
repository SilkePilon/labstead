import type { Box } from '@labstead/sandbox';
import type { FieldInfo, Plugin } from '@labstead/sdk';
import type { Host, HostContext, Link, Seen, Trust } from '../../../../apps/server/src/host/types.ts';
import type { Network } from '../stage/network.ts';

type CreateHost = (deps: { trust: Trust }) => Host;
const HOST = new URL('../../../../apps/server/src/host/index.ts', import.meta.url);

const memoryTrust = (onSeen: (place: string, seen: Seen) => void): Trust => {
  const known = new Map<string, string>();
  return {
    known: (link, place) => known.get(`${link} ${place}`),
    remember: (link, place, seen) => {
      known.set(`${link} ${place}`, seen.fingerprint);
      onSeen(place, seen);
    },
  };
};

const addressOf = (plugin: Plugin, fields: Record<string, string>) => {
  const known = Object.entries((plugin.connect?.fields ?? {}) as Record<string, FieldInfo>);
  const name = known.find(([, field]) => field.type === 'address')?.[0];
  return fields.address ?? (name === undefined ? undefined : fields[name]);
};

export interface HostNetworkOptions {
  plugin: Plugin;
  fields: Record<string, string>;
  anyCertificate?: boolean;
  session(signal: AbortSignal): ReturnType<Box['call']>;
  onSeen?(place: string, seen: Seen): void;
}

export async function hostNetwork({
  plugin,
  fields,
  anyCertificate,
  session,
  onSeen,
}: HostNetworkOptions): Promise<Network> {
  const { createHost } = (await import(HOST.href)) as { createHost: CreateHost };
  const host = createHost({ trust: memoryTrust(onSeen ?? (() => {})) });
  const { connect } = plugin;
  const infos = Object.entries((connect?.fields ?? {}) as Record<string, FieldInfo>);
  const address = addressOf(plugin, fields);
  const link: Link = {
    id: 'kit',
    via: connect?.via ?? (connect ? 'http' : 'none'),
    fields,
    ...(address === undefined ? {} : { address }),
    ...(connect?.headers ? { headers: connect.headers } : {}),
    ...(connect?.query ? { query: connect.query } : {}),
    ...(connect?.basic ? { basic: connect.basic } : {}),
    ...(connect?.cookies === undefined ? {} : { cookies: connect.cookies }),
    ...(anyCertificate === undefined ? {} : { anyCertificate }),
    ...(connect?.session ? { openSession: async (signal) => ((await session(signal)) ?? {}) as object } : {}),
  };
  const context: Omit<HostContext, 'callbacks'> = {
    link,
    fields,
    secrets: infos.filter(([, field]) => field.type === 'secret').map(([name]) => name),
    reach: plugin.reach ?? [],
  };
  return {
    ask: (call, callbacks) => {
      const scope = call.scope as { session?: boolean } | null;
      return host.call(call, { ...context, callbacks, ...(scope?.session ? { opening: true } : {}) });
    },
    close: () => host.close(),
  };
}
