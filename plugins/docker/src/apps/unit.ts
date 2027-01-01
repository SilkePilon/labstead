import type { Inspect, Labels, Summary } from '../engine/types.ts';
import { isId } from './image.ts';
import { type Place, readPlace } from './labels.ts';
import { findHelper, findService, type Helper, type Service } from './services.ts';

export interface Unit {
  id: string;
  name: string;
  image: string;
  labels: Labels;
  place: Place;
  env: Record<string, string>;
  service?: Service;
  helper?: Helper;
  through?: string;
  seen: Summary;
  details?: Inspect;
}

export const nameOf = ({ Names, Id }: Pick<Summary, 'Names' | 'Id'>) => {
  const names = (Names ?? []).map((name) => name.replace(/^\//, ''));
  return names.find((name) => !name.includes('/')) ?? names[0] ?? Id.slice(0, 12);
};

export const readEnv = (env: string[] | null | undefined) =>
  Object.fromEntries(
    (env ?? []).map((line) => {
      const split = line.indexOf('=');
      return split < 0 ? [line, ''] : [line.slice(0, split), line.slice(split + 1)];
    }),
  );

const imageOf = ({ Image, Labels }: Summary, details: Inspect | undefined) => {
  const named = details?.Config.Image;
  const text = isId(Image) && named && !isId(named) ? named : Image;
  return isId(text) ? (Labels?.['org.opencontainers.image.ref.name'] ?? text) : text;
};

const idOf = (name: string, place: Place) =>
  place.origin === 'service' && place.service && place.number
    ? [place.project, place.service, place.number].filter(Boolean).join('.')
    : name;

export function makeUnit(seen: Summary, details: Inspect | undefined, pods: Map<string, string>): Unit {
  const labels = seen.Labels ?? {};
  const name = nameOf(seen);
  const pod = pods.get(seen.Id);
  const place = readPlace(labels);
  if (pod && !place.project) Object.assign(place, { project: pod, service: name.replace(`${pod}-`, '') });
  const image = imageOf(seen, details);
  const helper = findHelper(image);
  const service = findService(image);
  const mode = details?.HostConfig.NetworkMode ?? seen.HostConfig?.NetworkMode ?? '';
  return {
    id: idOf(name, place),
    name,
    image,
    labels,
    place,
    env: readEnv(details?.Config.Env),
    ...(service ? { service } : {}),
    ...(helper ? { helper } : {}),
    ...(mode.startsWith('container:') ? { through: mode.slice(10) } : {}),
    seen,
    ...(details ? { details } : {}),
  };
}

export const keyOf = ({ place, name }: Unit) => place.service ?? name;
export const isPublished = ({ seen, details }: Unit) =>
  (seen.Ports ?? []).some(({ PublicPort }) => PublicPort) ||
  Object.values(details?.HostConfig.PortBindings ?? {}).some((list) => (list ?? []).length > 0) ||
  details?.HostConfig.NetworkMode === 'host';
