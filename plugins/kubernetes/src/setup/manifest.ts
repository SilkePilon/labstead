import type { Raw, Thing } from '../api/objects.ts';
import { ownerOf } from '../api/objects.ts';

const noise =
  /^(kubectl\.kubernetes\.io\/last-applied-configuration|deployment\.kubernetes\.io\/revision|deprecated\.daemonset\.template\.generation|autoscaling\.alpha\.kubernetes\.io\/.*|pv\.kubernetes\.io\/bind-completed|pv\.kubernetes\.io\/bound-by-controller)$/;

const isEmpty = (value: unknown) => value !== null && typeof value === 'object' && Object.keys(value).length === 0;

const defaults: Record<string, unknown> = {
  terminationMessagePath: '/dev/termination-log',
  terminationMessagePolicy: 'File',
  dnsPolicy: 'ClusterFirst',
  schedulerName: 'default-scheduler',
  progressDeadlineSeconds: 600,
  revisionHistoryLimit: 10,
  creationTimestamp: null,
};

function tidy(value: Raw): Raw {
  if (Array.isArray(value)) return value.map(tidy);
  if (value === null || typeof value !== 'object') return value;
  const entries = Object.entries(value).filter(
    ([key, one]) =>
      !(key in defaults && defaults[key] === one) &&
      !(key === 'securityContext' && isEmpty(one)) &&
      !(key === 'resources' && isEmpty(one)),
  );
  return Object.fromEntries(entries.map(([key, one]) => [key, tidy(one)]));
}

export function cleanManifest({ status: _status, ...thing }: Thing): Thing {
  const {
    managedFields: _managed,
    uid: _uid,
    resourceVersion: _version,
    generation: _generation,
    creationTimestamp: _created,
    selfLink: _link,
    ownerReferences: _owners,
    annotations = {},
    ...metadata
  } = thing.metadata as Raw;
  const kept = Object.fromEntries(Object.entries(annotations).filter(([key]) => !noise.test(key)));
  const { apiVersion, kind, metadata: _metadata, ...rest } = thing;
  return tidy({
    apiVersion,
    kind,
    metadata: { ...metadata, ...(isEmpty(kept) ? {} : { annotations: kept }) },
    ...rest,
  });
}

export const fileName = (thing: Thing): string =>
  `${thing.metadata.namespace ?? 'cluster'}/${thing.kind?.toLowerCase()}-${thing.metadata.name}.yaml`;

export const isMade = (thing: Thing): string | undefined => {
  const owner = ownerOf(thing.metadata);
  return owner && owner.kind !== 'Application' ? owner.kind : undefined;
};

export const containersOf = (thing: Thing): Raw[] => thing.spec?.template?.spec?.containers ?? [];
