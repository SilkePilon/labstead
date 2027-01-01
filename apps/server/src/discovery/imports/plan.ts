import type { ImportPreview, PluginEntry } from '@labstead/protocol';
import type { Imported, ImportedConnection, ImportedLink } from '@labstead/sdk';
import type { Core } from '../../core.ts';
import type { App, Part } from '../apps/rules.ts';
import { addressName, fitFields } from '../creds.ts';
import { sameAddress } from '../importers/read/address.ts';
import { findPlugin } from './products.ts';

export interface PlannedLink {
  link: ImportedLink;
  app?: App;
  name?: string;
  logo?: string;
  address?: string;
}
export interface PlannedConnection {
  product: string;
  name: string;
  state: 'open' | 'known' | 'missing' | 'incomplete';
  entry?: PluginEntry;
  fields: Record<string, string>;
  app?: string;
}
export interface PlannedCheck {
  name: string;
  target: string;
  every?: number;
  paused?: boolean;
}
export interface Plan {
  apps: PlannedLink[];
  links: ImportedLink[];
  connections: PlannedConnection[];
  checks: PlannedCheck[];
  pages: { name: string; items: ImportedLink[] }[];
  rules: { app: string; name: string; how: 'auto' | 'manual' | 'off'; pin?: boolean }[];
  skipped: string[];
  known: number;
}
export interface KnownHome {
  links: { address: string }[];
  checks: string[];
  reached(plugin: string, app: string): string | undefined;
}

const plainHost = (target: string) => target.replace(/^\w+:\/\//, '');

export function makePlan(core: Core, imported: Imported, home: KnownHome): Plan {
  const parts = core.items.all('part') as Part[];
  const routes = core.items.all('route') as (App & { host?: string })[];
  const catalog = core.plugins.catalog();
  const plan: Plan = {
    apps: [],
    links: [],
    connections: [],
    checks: [],
    pages: [],
    rules: [],
    skipped: [...(imported.skipped ?? [])],
    known: 0,
  };

  const byContainer = (name: string | undefined) => {
    const part = name ? parts.find((one) => one.name.toLowerCase() === name.toLowerCase()) : undefined;
    return part?.app ? (core.items.one('app', part.app) as App | undefined) : undefined;
  };
  const byAddress = (address: string | undefined) =>
    address ? (core.items.find('app', { address }) as App | undefined) : undefined;
  const appOf = (link: ImportedLink) => byContainer(link.container) ?? byAddress(link.inner) ?? byAddress(link.address);
  const isKnownLink = (address: string) => home.links.some((one) => sameAddress(one.address, address));

  const machines = core.items.all('machine') as (App & { hostnames?: string[] })[];
  const isSamePort = (app: App, address: string) => {
    if (!app.link || !URL.canParse(address) || !URL.canParse(app.link)) return false;
    const [own, other] = [new URL(app.link), new URL(address)];
    const names = machines
      .filter(({ id }) => app.machines?.includes(id))
      .flatMap(({ id, name, hostnames = [] }) => [id, name, ...hostnames]);
    return own.port === other.port && names.some((name) => name.toLowerCase() === other.hostname);
  };
  for (const link of imported.links ?? []) {
    const app = appOf(link);
    if (!app) {
      if (!link.address) plan.skipped.push(`${link.name}, because it has no address`);
      else if (isKnownLink(link.address)) plan.known++;
      else plan.links.push(link);
      continue;
    }
    const host = URL.canParse(link.address) ? new URL(link.address).host : undefined;
    const open = [
      app.link,
      ...routes.filter((route) => route.app === app.id).map((route) => route.host && `https://${route.host}`),
    ];
    const fresh =
      host &&
      !open.some((one) => one && URL.canParse(one) && new URL(one).host === host) &&
      !isSamePort(app, link.address) &&
      !isKnownLink(link.address);
    const planned: PlannedLink = {
      link,
      app,
      ...(link.name !== app.name ? { name: link.name } : {}),
      ...(link.logo && !app.logo ? { logo: link.logo } : {}),
      ...(fresh ? { address: link.address } : {}),
    };
    if (planned.name || planned.logo || planned.address) plan.apps.push(planned);
    else plan.known++;
  }

  const connected = core.plugins.connections();
  const planConnection = ({ plugin: product, name, fields }: ImportedConnection): PlannedConnection => {
    const entry = findPlugin(catalog, product);
    const title = name ?? entry?.name ?? product;
    if (!entry) return { product, name: title, state: 'missing', fields };
    const app = byAddress(fields.address);
    const address = (app && home.reached(entry.id, app.id)) ?? fields.address;
    const fitted = fitFields(entry, { ...fields, address });
    const field = addressName(entry);
    const known = connected.some(
      (one) =>
        one.plugin === entry.id &&
        ((app && one.app === app.id) ||
          (field && address && one.fields[field] && plainHost(one.fields[field]!) === plainHost(address))),
    );
    const state = known ? 'known' : fitted.missing.length ? 'incomplete' : 'open';
    return { product, name: title, state, entry, fields: fitted.fields, ...(app ? { app: app.id } : {}) };
  };
  for (const connection of imported.connections ?? []) {
    const planned = planConnection(connection);
    if (planned.state === 'known') plan.known++;
    plan.connections.push(planned);
  }

  const targets = new Set(home.checks.map(plainHost));
  for (const check of imported.checks ?? []) {
    if (
      byContainer(check.container) ??
      (check.type === 'http' || check.type === 'tcp' ? byAddress(check.target) : undefined)
    ) {
      plan.known++;
      continue;
    }
    if (check.type === 'ping' || check.type === 'dns' || check.type === 'container') {
      plan.skipped.push(`${check.name}: ${check.type} checks`);
      continue;
    }
    const target = check.type === 'tcp' ? `tcp://${check.target}` : check.target;
    if (targets.has(plainHost(target))) plan.known++;
    else {
      targets.add(plainHost(target));
      plan.checks.push({
        name: check.name,
        target,
        ...(check.every ? { every: check.every } : {}),
        ...(check.paused ? { paused: true } : {}),
      });
    }
  }

  const links = imported.links ?? [];
  plan.pages = (imported.pages ?? [])
    .map(({ name, items }) => ({
      name,
      items: items.flatMap((item) => links.find((link) => link.name === item) ?? []),
    }))
    .filter(({ items }) => items.length > 0);
  for (const { container, how, pin } of imported.rules ?? []) {
    const app = byContainer(container);
    if (app && how && !plan.rules.some((rule) => rule.app === app.id))
      plan.rules.push({ app: app.id, name: app.name, how, ...(pin ? { pin } : {}) });
  }
  return plan;
}

export const previewOf = (
  plan: Plan,
  tests: Map<PlannedConnection, { ok: boolean; fault?: string }>,
): ImportPreview => ({
  apps: plan.apps.map(({ link, app, address }) => ({
    name: link.name,
    app: app!.id,
    ...((link.logo ?? app!.logo) ? { logo: link.logo ?? app!.logo } : {}),
    ...(address ? { address } : {}),
  })),
  links: plan.links.map(({ name, address, logo }) => ({ name, address, ...(logo ? { logo } : {}) })),
  connections: plan.connections.map((one) => {
    const test = tests.get(one);
    const state =
      one.state === 'open' ? (test?.ok ? 'ready' : 'refused') : one.state === 'incomplete' ? 'refused' : one.state;
    const fault = one.state === 'incomplete' ? 'The key is missing' : test?.fault;
    return { plugin: one.entry?.id ?? one.product, name: one.name, state, ...(fault ? { fault } : {}) };
  }),
  checks: plan.checks.map(({ name, target, every }) => ({ name, target, every: every ?? null })),
  pages: plan.pages.map(({ name, items }) => ({ name, widgets: items.length })),
  rules: plan.rules.map(({ name, how }) => ({ app: name, how })),
  skipped: [...new Set(plan.skipped)],
  known: plan.known,
});
