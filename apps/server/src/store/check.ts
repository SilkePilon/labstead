import { imagePath } from './around.ts';
import { known, type StoreEntry, textsOf, used } from './format.ts';

export interface KnownImage {
  processors: string[];
}
const secretName = /(pass|password|secret|token|pepper|_key|apikey)$/i;
const harmless = /^(|true|false|\d+|\/.*)$/i;
const loose = /^(latest|stable|main|master|edge|nightly|develop|release|\d+|v\d+)$/;

const duplicates = (list: (string | number)[]) => [...new Set(list.filter((one, at) => list.indexOf(one) !== at))];

export const checkApp = (
  app: StoreEntry,
  images: Record<string, KnownImage>,
  hasLogo: (slug: string) => boolean,
  offers: Set<string>,
): string[] => {
  const faults: string[] = [];
  const say = (text: string) => faults.push(`${app.id}: ${text}`);
  const services = Object.entries(app.services);

  if (!hasLogo(app.logo ?? app.id)) say(`there is no logo ${app.logo ?? app.id}`);
  if (services.filter(([, { web }]) => web !== undefined).length > 1) say('only one service can have a web page');
  for (const port of duplicates(services.flatMap(([, { open }]) => Object.values(open).map((one) => one.port))))
    say(`port ${port} is opened twice`);
  for (const name of duplicates(services.flatMap(([, { data }]) => Object.keys(data)).filter((one) => one !== 'data')))
    say(`the data folder ${name} is used by two services`);

  const mentions = services.flatMap(([, service]) => textsOf(service).flatMap(used));
  for (const { kind, name } of mentions) {
    if (!known.test(kind)) say(`{${kind}} is not known`);
    if (kind === 'secret' && !app.secrets[name!]) say(`the secret ${name} is not described`);
    if (kind === 'ask' && !app.ask[name!]) say(`the question ${name} is not described`);
  }
  const mentioned = (kind: string, name: string) =>
    mentions.some((one) => one.kind === kind && one.name === name) ||
    JSON.stringify(app.connect).includes(`{${kind}.${name}}`);
  for (const name of Object.keys(app.secrets)) if (!mentioned('secret', name)) say(`the secret ${name} is not used`);
  for (const name of Object.keys(app.ask)) if (!mentioned('ask', name)) say(`the question ${name} is not used`);
  for (const key of ['folders', 'devices'] as const) {
    const seen = new Set(services.flatMap(([, service]) => Object.keys(service[key])));
    for (const name of seen) if (!app[key][name]) say(`${name} is not described under ${key}`);
    for (const name of Object.keys(app[key])) if (!seen.has(name)) say(`${name} under ${key} is not used`);
  }

  for (const [name, service] of services) {
    const { image, needs, variables, web, open, inner } = service;
    for (const one of needs) if (!app.services[one]) say(`${name} needs ${one}, which does not exist`);
    if (!image) {
      say(`${name} has no image`);
      continue;
    }
    const tag = image.slice(image.lastIndexOf(':') + 1);
    if (loose.test(tag) && !app.latest) say(`${image} has no exact version, and no reason under latest`);
    const found = images[image];
    if (!found) say(`${image} is not in images.json. Run node apps/server/src/store/tools/images.ts`);
    else
      for (const one of app.processors) if (!found.processors.includes(one)) say(`${image} does not exist for ${one}`);
    for (const [variable, value] of Object.entries(variables))
      if (secretName.test(variable) && !/\{(secret|ask)\./.test(String(value)) && !harmless.test(String(value)))
        say(`${variable} has a fixed value`);
    const ports = [...(web === undefined ? [] : [web]), ...inner, ...Object.values(open).map((one) => one.port)];
    for (const port of duplicates(ports)) say(`${name} lists port ${port} twice`);
  }
  const own = new Set(services.flatMap(([, { image }]) => (image ? [imagePath(image)] : [])));
  for (const one of app.also) if (own.has(imagePath(one))) say(`${one} under also is the same image`);
  for (const want of Object.keys(app.wants)) if (!offers.has(want)) say(`no app offers ${want}`);
  return faults;
};

export const checkStore = (
  apps: StoreEntry[],
  images: Record<string, KnownImage>,
  hasLogo: (slug: string) => boolean,
): string[] => {
  const offers = new Set(apps.flatMap((app) => app.offers));
  const ports = apps.flatMap(({ id, port }) => (port ? [{ id, port }] : []));
  const twice = duplicates(ports.map(({ port }) => port)).map(
    (port) =>
      `port ${port} is the first choice of ${ports
        .filter((one) => one.port === port)
        .map(({ id }) => id)
        .join(' and ')}`,
  );
  return [...apps.flatMap((app) => checkApp(app, images, hasLogo, offers)), ...twice];
};
