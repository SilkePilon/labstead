import type { Texts } from '../api/objects.ts';
import type { Snapshot } from '../live/cluster.ts';
import type { Ingress } from '../live/types.ts';
import { isSystemSpace } from '../read/groups.ts';

export interface WebHabit {
  source: Ingress['source'] | undefined;
  className?: string;
  domain?: string;
  issuer?: Texts;
  tls: 'secret' | 'shared' | 'none';
  parents: string[];
}

const commonest = (values: (string | undefined)[]): string | undefined => {
  const counts = new Map<string, number>();
  for (const value of values) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort(([, a], [, b]) => b - a)[0]?.[0];
};
const domainOf = (host: string): string | undefined => {
  const plain = host.replace(/^\*\./, '');
  return host.includes('.') && !/^[\d.]+$/.test(host) ? plain.slice(plain.indexOf('.') + 1) : undefined;
};

export function webHabit(snapshot: Snapshot): WebHabit {
  const all = [...snapshot.ingresses, ...snapshot.httpRoutes, ...snapshot.ingressRoutes];
  const own = all.filter(({ space }) => !isSystemSpace(space));
  const used = own.length > 0 ? own : all;
  const source = commonest(used.map((route) => route.source)) as WebHabit['source'];
  const alike = used.filter((route) => route.source === source);
  const classes = snapshot.ingressClasses;
  const className =
    commonest(alike.map((route) => route.className)) ??
    classes.find(({ standard }) => standard)?.name ??
    classes[0]?.name;
  const same = alike.filter((route) => (route.className ?? className) === className);
  const secure = same.filter((route) => route.secure !== 'none');
  const issuers = Object.fromEntries(
    Object.entries(
      secure.find((route) => Object.keys(route.marks).some((key) => key.startsWith('cert-manager.io/')))?.marks ?? {},
    ).filter(([key]) => /^cert-manager\.io\/(cluster-)?issuer$/.test(key)),
  );
  const domain = commonest(same.flatMap(({ rules }) => rules.map(({ host }) => domainOf(host))));
  return {
    source: source ?? (classes.length > 0 ? 'Ingress' : undefined),
    ...(className ? { className } : {}),
    ...(domain ? { domain } : {}),
    ...(Object.keys(issuers).length > 0 ? { issuer: issuers } : {}),
    tls:
      secure.length * 2 <= same.length
        ? 'none'
        : Object.keys(issuers).length > 0 || /tailscale/.test(className ?? '')
          ? 'secret'
          : 'shared',
    parents: commonest(alike.map(({ parents }) => parents.join(' ')))?.split(' ') ?? [],
  };
}

export const hasLoadBalancer = ({ services }: Snapshot): boolean =>
  services.some(({ type, entries }) => type === 'LoadBalancer' && entries.length > 0);
export const standardStorage = ({ storageClasses }: Snapshot): string | undefined =>
  storageClasses.find(({ standard }) => standard)?.name ??
  (storageClasses.length === 1 ? storageClasses[0]!.name : undefined);
