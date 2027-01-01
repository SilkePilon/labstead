import type { Connect, Finds, Guide, Plugin } from '../plugin.ts';
import { either, isFunction, type Report } from './problem.ts';
import { checkMarks, checkWords } from './words.ts';

const fieldTypes = new Set(['text', 'address', 'secret', 'choice']);
const vias = new Set(['http', 'docker', 'kubernetes', 'ssh', 'mqtt', 'snmp', 'none']);
const verbs = /^(Get|Create|Find|Choose|Set up|About) /;
const privateHost = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?f[cd])/;

export function checkGuide(report: Report, where: string, guide: Guide): void {
  checkWords(report, `${where}.get`, guide.get, { max: 20 });
  if (!verbs.test(guide.get))
    report.error(`${where}.get`, `"${guide.get}" is a button`, 'Start with Get, Create, Find, Choose, Set up or About');
  const steps = guide.steps ?? [];
  if (steps.length < 2 || steps.length > 4)
    report.error(`${where}.steps`, `There are ${steps.length} steps`, 'Use 2 to 4');
  for (const [index, step] of steps.entries()) {
    checkWords(report, `${where}.steps.${index + 1}`, step, { max: 78, starts: false });
    checkMarks(report, `${where}.steps.${index + 1}`, step);
  }
  checkWords(report, `${where}.access`, guide.access, { max: 48 });
  if (guide.why !== undefined) checkWords(report, `${where}.why`, guide.why, { max: 100 });
  if (guide.wide && !guide.why)
    report.error(where, 'The key may do more than needed', 'Say in why that the service has nothing smaller');
  if (guide.wide && /read.only/i.test(guide.access)) report.error(where, 'wide does not fit a key that is read only');
  if (!/^https:\/\//.test(guide.docs ?? ''))
    report.error(`${where}.docs`, 'The link to the official documentation is missing');
  const { open } = guide;
  if (!open) return;
  checkWords(report, `${where}.open.label`, open.label, { max: 15 });
  if (open.path === undefined && open.url === undefined)
    report.error(`${where}.open`, 'The button leads nowhere', 'Add path or url');
  if (open.path !== undefined && !open.path.startsWith('/')) report.error(`${where}.open.path`, 'A path starts with /');
  if (open.url !== undefined && !/^https:\/\//.test(open.url))
    report.error(`${where}.open.url`, 'The link starts with https://');
}

const placeholders = (texts: Record<string, string> | undefined) =>
  Object.values(texts ?? {}).flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map(([, name]) => name!));

export function checkConnect(report: Report, connect: Connect<any, any>, { needs, reach = [] }: Plugin): void {
  const fields = (connect.fields ?? {}) as Record<string, { type: string; label?: string; optional?: boolean }>;
  const names = Object.keys(fields);
  if (connect.via !== undefined && !vias.has(connect.via))
    report.error('connect.via', `There is no way "${connect.via}"`, either(vias));
  for (const [name, field] of Object.entries(fields)) {
    if (!fieldTypes.has(field.type)) {
      report.error(
        `connect.fields.${name}`,
        `A connection cannot have a field of type ${field.type}`,
        either(fieldTypes),
      );
    }
    if (field.label !== undefined) checkWords(report, `connect.fields.${name}.label`, field.label, { max: 24 });
    if (/key|token|password|secret/i.test(name) && field.type !== 'secret') {
      report.error(
        `connect.fields.${name}`,
        'This looks like a secret, but everybody could read it',
        'Use the type secret',
      );
    }
  }
  const http = connect.via === undefined || connect.via === 'http';
  if (
    http &&
    !needs &&
    names.length > 0 &&
    !names.some((name) => fields[name]?.type === 'address') &&
    !connect.signIn &&
    reach.length === 0
  ) {
    report.warn('connect.fields', 'There is no address', 'Add an address field, or name the hosts in reach');
  }
  const basic = connect.basic ? [connect.basic.user, connect.basic.password].filter((name) => name !== undefined) : [];
  for (const name of [
    ...placeholders(connect.headers),
    ...placeholders(connect.query),
    ...basic.flatMap((text) => placeholders({ text })),
  ]) {
    if (!names.includes(name)) report.error('connect', `{${name}} is not a field of the connection`, either(names));
  }
  const needsKey = names.some((name) => fields[name]?.type === 'secret' && !fields[name]?.optional);
  if (connect.guide) checkGuide(report, 'connect.guide', connect.guide);
  else if (needsKey)
    report.error('connect.guide', 'Nobody knows where to find the key', 'Add a guide with 2 to 4 steps');
  const { signIn } = connect;
  if (signIn && 'pin' in signIn && !signIn.check.includes('{id}'))
    report.error('connect.signIn.check', 'It is not clear which sign-in is meant', 'Put {id} in the address');
  if (!isFunction(connect.test))
    report.error(
      'connect.test',
      'The connection cannot be tried before it is saved',
      'Add test, with one small request',
    );
}

export function checkReach(report: Report, reach: string[], fields: string[]): void {
  for (const host of reach) {
    const where = `reach.${host}`;
    const name = host.replace(/\{(\w+)\}/g, (_all, field: string) => {
      if (!fields.includes(field)) report.error(where, `{${field}} is not a field of the connection`, either(fields));
      return 'field';
    });
    if (/^[a-z]+:\/\//.test(name) || name.includes('/'))
      report.error(where, 'This is not a host', 'Leave out https:// and the path');
    else if (!/^(\*\.)?[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+)?$/i.test(name)) report.error(where, 'This is not a host');
    else if (name.startsWith('*.') && name.slice(2).split('.').length < 2)
      report.error(where, 'This allows far too much', 'Name the host');
    else if (name.startsWith('*.'))
      report.warn(where, 'This allows every host below it', 'Name the hosts when they are known');
    else if (privateHost.test(name))
      report.error(where, 'This is an address in one network', 'Ask for it with an address field');
  }
  if (reach.length > 8)
    report.warn('reach', `The plugin may talk to ${reach.length} hosts`, 'Leave out what it does not need');
}

export function checkFinds(report: Report, finds: Finds[], plugin: Plugin): void {
  const fields = Object.keys(plugin.connect?.fields ?? {});
  for (const [index, find] of finds.entries()) {
    const where = finds.length > 1 ? `finds.${index + 1}` : 'finds';
    for (const image of find.images ?? []) {
      if (image !== image.toLowerCase())
        report.error(where, `"${image}" has a capital letter`, 'Names of images are in small letters');
      if (/:[^/]*$/.test(image))
        report.error(where, `"${image}" has a tag`, 'Leave out the tag, then every version is found');
    }
    for (const port of [find.port, ...(find.ports ?? [])]) {
      if (port !== undefined && !(Number.isInteger(port) && port > 0 && port < 65536))
        report.error(where, `${port} is not a port`);
    }
    if (find.probe && !find.probe.path.startsWith('/')) report.error(where, 'The path of the probe starts with /');
    for (const { field, run, makes } of find.unlock ?? []) {
      if (run && !makes)
        report.error(
          where,
          `unlock runs a command for "${field}" without saying what it makes`,
          'Add makes, such as "Creates a user that can only read"',
        );
      if (!fields.includes(field))
        report.error(where, `unlock fills "${field}", which is not a field of the connection`, either(fields));
    }
  }
}
