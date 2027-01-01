import type { Change, Json, Setup, Variable } from '@labstead/sdk';
import { findTarget, type Held } from '../act/find.ts';
import { readImage } from '../apps/image.ts';
import type { AnyLab } from '../engine/types.ts';
import { Edits } from './edits.ts';
import { escapeDollar, soleName } from './interpolate.ts';
import type { Plain } from './project.ts';
import { type Composed, imageOf, isComposed, shareComposed } from './read.ts';
import { isSecret } from './secrets.ts';
import { envEntries } from './service.ts';
import { writeSize } from './sizes.ts';
import { healthOf, restartNames, retriesFor } from './words.ts';

type Wanted = Partial<Setup>;

function planImage(edits: Edits, image: string): void {
  const { source, body } = edits.home('image');
  const raw = String(body.image ?? '');
  const [, before, name] = /^([^$]+:)\$\{?([A-Za-z_]\w*)[^}]*\}?$/.exec(raw) ?? [];
  const { tag, digest } = readImage(image);
  const sole = soleName(raw);
  const file = sole ? edits.knows(sole) : undefined;
  if (sole && file) edits.setVariable(file, sole, image);
  else if (before && name && tag && image.startsWith(before)) {
    const place = edits.knows(name) ?? edits.sharedFile();
    if (place) edits.setVariable(place, name, digest ? `${tag}@${digest}` : tag);
    else edits.wish(source, ['image'], image);
  } else edits.wish(source, ['image'], image);
}

function planLimits(edits: Edits, change: Wanted): void {
  const long = edits.home('deploy').body.deploy?.resources as Plain | undefined;
  const set = (short: string, path: string[], value: Json | undefined) => {
    if (edits.home(short).body[short] !== undefined) edits.setScalar(short, [short], value);
    else if (long) edits.setScalar('deploy', ['deploy', 'resources', ...path], value);
    else if (value !== undefined) edits.setScalar(short, [short], value);
  };
  if (change.memory !== undefined)
    set('mem_limit', ['limits', 'memory'], change.memory === null ? undefined : writeSize(change.memory));
  if (change.reserved !== undefined)
    set(
      'mem_reservation',
      ['reservations', 'memory'],
      change.reserved === null ? undefined : writeSize(change.reserved),
    );
  if (change.cpu !== undefined) {
    const inDeploy = long !== undefined && edits.home('cpus').body.cpus === undefined;
    const value = change.cpu === null ? undefined : inDeploy ? String(change.cpu) : change.cpu;
    set('cpus', ['limits', 'cpus'], value);
  }
}

const published = /^(?:(\[[^\]]+\]|[\d.]+|\$\{[^}]*\}):)?((?:\d|\$)[^:/]*):(\d[^:/]*)(\/\w+)?$/;

function planReach(edits: Edits, reach: NonNullable<Setup['reach']>): void {
  if (reach === 'public')
    throw new Error('Make the app public in the reverse proxy or tunnel. Docker itself cannot do that');
  const { source, body } = edits.home('ports');
  const ports = (body.ports ?? []) as (string | number | Plain)[];
  const local = reach === 'local';
  for (const [index, port] of ports.entries()) {
    if (typeof port === 'object') {
      if (local !== (port.host_ip === '127.0.0.1'))
        edits.wish(source, ['ports', index, 'host_ip'], local ? '127.0.0.1' : undefined);
      continue;
    }
    const [, ip, outside, inside, type = ''] = published.exec(String(port)) ?? [];
    if (!outside || !inside)
      throw new Error(`The port ${port} gets a random number, so its exposure cannot be changed`);
    const plain = `${outside}:${inside}${type}`;
    const wanted = local ? `127.0.0.1:${plain}` : ip && /^127\./.test(ip) ? plain : String(port);
    if (wanted !== String(port)) edits.wish(source, ['ports', index], wanted);
  }
}

function planVariables(edits: Edits, { resolved }: Composed, variables: Variable[]): void {
  const { source, body } = edits.home('environment');
  const own = envEntries(body.environment);
  const isList = Array.isArray(body.environment);
  const wanted = new Map(variables.map((variable) => [variable.name, variable]));
  const removed: number[] = [];
  let added = own.length;
  const write = (name: string, text: string) => {
    const index = own.findIndex(([one]) => one === name);
    if (isList) edits.wish(source, ['environment', index < 0 ? added++ : index], `${name}=${text}`);
    else edits.wish(source, ['environment', name], text);
  };
  for (const { name, value, secret } of variables) {
    const known = resolved.env.get(name);
    if (value === undefined) {
      if (secret === undefined && !known) write(name, '');
      continue;
    }
    if (known?.value === value) continue;
    const variable = soleName(known?.raw);
    const place = variable ? edits.knows(variable) : undefined;
    if (variable && place) edits.setVariable(place, variable, value);
    else if (known && known.from !== 'environment') edits.setVariable(known.from, name, value);
    else if (!known && isSecret(name, value) && edits.sharedFile()) {
      edits.setVariable(edits.sharedFile()!, name, value);
      write(name, `\${${name}}`);
    } else write(name, escapeDollar(value));
  }
  for (const [name, { from }] of resolved.env) {
    if (wanted.has(name)) continue;
    if (from !== 'environment') {
      edits.setVariable(from, name, undefined);
      continue;
    }
    const index = own.findIndex(([one]) => one === name);
    if (index < 0) throw new Error(`${name} comes from another file, so it cannot be removed here`);
    if (isList) removed.push(index);
    else edits.wish(source, ['environment', name], undefined);
  }
  for (const index of removed.sort((a, b) => b - a)) edits.wish(source, ['environment', index], undefined);
}

async function planHealth(
  lab: AnyLab,
  edits: Edits,
  wait: number | null,
  imageId: string,
  own: Parameters<typeof healthOf>[0],
): Promise<void> {
  if (wait === null) return edits.setScalar('healthcheck', ['healthcheck', 'disable'], true);
  const { body } = edits.home('healthcheck');
  const image = await imageOf(lab, imageId);
  const check = healthOf(own?.Test?.[0] === 'NONE' ? undefined : own, image?.Config?.Healthcheck);
  if (body.healthcheck?.disable !== undefined) edits.setScalar('healthcheck', ['healthcheck', 'disable'], undefined);
  if (!check) throw new Error('The image has no health check');
  edits.setScalar('healthcheck', ['healthcheck', 'retries'], retriesFor(wait, check.interval));
}

const unsupported = { replicas: 'The number of copies', machines: 'The machine', chart: 'A chart' } as const;

export function checkChange(change: Wanted): void {
  for (const [key, what] of Object.entries(unsupported))
    if (change[key as keyof Setup] !== undefined && !(key === 'replicas' && change.replicas === 1))
      throw new Error(`${what} cannot be changed in Docker`);
}

export async function planSetup(
  lab: AnyLab,
  { item, change }: { item: Held; change: Wanted },
): Promise<{ files: Change[] }> {
  checkChange(change);
  const { main, view } = await findTarget(lab, item);
  const composed = await shareComposed(lab, main, view.units);
  if (!isComposed(composed)) return { files: [] };
  const edits = new Edits(lab, composed.project, composed.service);
  if (change.image !== undefined) planImage(edits, change.image);
  planLimits(edits, change);
  if (change.restart !== undefined) edits.setScalar('restart', ['restart'], restartNames[change.restart]);
  if (change.wait !== undefined)
    await planHealth(lab, edits, change.wait, main.seen.ImageID, main.details?.Config.Healthcheck);
  if (change.reach !== undefined) planReach(edits, change.reach);
  if (change.variables !== undefined) planVariables(edits, composed, change.variables);
  return { files: await edits.finish() };
}
