import { HostError } from '@labstead/sdk';
import { type AnyLab, change, clear, find, read } from '../api/client.ts';
import { conditionOf } from '../api/objects.ts';
import { amountOf, writeBytes } from '../api/quantity.ts';
import { pathOf, resources } from '../api/resources.ts';
import { eachOf, theCluster } from '../live/cluster.ts';
import { groupedNow, localId, type Target } from '../target.ts';

const claimOf = (lab: AnyLab, item: Target) => {
  const [space = '', name = ''] = localId(lab, item).split('/');
  if (['folder', 'share'].includes(space))
    throw new HostError('input', `${item.name} is a folder of a machine, not a volume of the cluster`);
  return { space, name };
};

export async function expandClaim(lab: AnyLab, space: string, name: string, size: number): Promise<void> {
  const claim = await read(lab, resources.claims, space, name);
  const now = amountOf(claim.status?.capacity?.storage) ?? 0;
  const asked = amountOf(claim.spec?.resources?.requests?.storage) ?? 0;
  if (size <= Math.max(now, asked)) throw new HostError('input', 'A volume cannot be made smaller');
  const storage = theCluster().reflectors.storageClasses.all.find((one) => one.name === claim.spec?.storageClassName);
  if (storage && !storage.grows) throw new HostError('input', `Volumes of ${storage.name} cannot be expanded`);
  await change(lab, pathOf(resources.claims, space, name), {
    spec: { resources: { requests: { storage: writeBytes(size) } } },
  });
  lab.step('Volume is growing…');
  for (let turn = 0; turn < 300; turn++) {
    const next = await read(lab, resources.claims, space, name);
    if ((amountOf(next.status?.capacity?.storage) ?? 0) >= size) return;
    if (conditionOf(next, 'FileSystemResizePending')?.status === 'True') {
      lab.note('The app sees the new size after its next restart');
      return;
    }
    await lab.sleep(2000);
  }
  throw new HostError('timeout', 'The volume has not grown after 10 minutes');
}

export const expandVolume = (lab: AnyLab, item: Target, size: number) => {
  const { space, name } = claimOf(lab, item);
  return expandClaim(lab, space, name, size);
};

export async function removeVolume(lab: AnyLab, item: Target): Promise<void> {
  const { space, name } = claimOf(lab, item);
  const grouped = await groupedNow(lab);
  const user = grouped.units.find(
    (unit) =>
      unit.space === space && (unit.claims.includes(name) || unit.pods.some(({ claims }) => claims.includes(name))),
  );
  if (user) throw new HostError('input', `${user.name} still uses ${name}`);
  await removeClaim(lab, space, name);
}

export async function removeClaim(lab: AnyLab, space: string, name: string): Promise<void> {
  const claim = await find(lab, resources.claims, space, name);
  if (!claim) return;
  const volume = claim.spec?.volumeName as string | undefined;
  await clear(lab.delete(pathOf(resources.claims, space, name)));
  if (volume) await removeDisk(lab, volume, false);
}

async function removeDisk(lab: AnyLab, name: string, force: boolean): Promise<void> {
  const volume = await find(lab, resources.volumes, undefined, name);
  if (!volume) return;
  const made = 'pv.kubernetes.io/provisioned-by' in (volume.metadata.annotations ?? {});
  if (made && volume.spec?.persistentVolumeReclaimPolicy === 'Retain') {
    await change(lab, pathOf(resources.volumes, undefined, name), {
      spec: { persistentVolumeReclaimPolicy: 'Delete' },
    });
  } else if (!made && force) {
    await clear(lab.delete(pathOf(resources.volumes, undefined, name)));
    lab.note('The cluster forgot the volume. The files on the storage itself were not deleted');
  }
}

export async function removeUnused(lab: AnyLab, item: Target): Promise<void> {
  const id = localId(lab, item);
  const [type, first = '', second = ''] = id.split('/');
  if (type === 'volume') return removeDisk(lab, first, true);
  if (type === 'claim') return removeVolume(lab, { ...item, id: `${first}/${second}`, from: [] });
  const done = theCluster().reflectors.pods.all.filter(
    ({ phase, owner }) => (phase === 'Failed' || phase === 'Succeeded') && owner?.kind !== 'Job',
  );
  await eachOf(done, (pod) => clear(lab.delete(pathOf(resources.pods, pod.space, pod.name))));
}

export async function renewCertificate(lab: AnyLab, item: Target): Promise<void> {
  const [space = '', name = ''] = localId(lab, item).split('/');
  const certificate = await find(lab, resources.certificates, space, name);
  if (!certificate)
    throw new HostError('input', `${item.name} is not managed by cert-manager and has to be replaced by hand`);
  const conditions = (certificate.status?.conditions ?? []).filter(({ type }: { type: string }) => type !== 'Issuing');
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  const issuing = {
    type: 'Issuing',
    status: 'True',
    reason: 'ManuallyTriggered',
    message: 'Renewed on request',
    lastTransitionTime: now,
    observedGeneration: certificate.metadata.generation,
  };
  await clear(
    lab.put(pathOf(resources.certificates, space, name, 'status'), {
      ...certificate,
      status: { ...certificate.status, conditions: [...conditions, issuing] },
    }),
  );
  const before = certificate.status?.notAfter;
  for (let turn = 0; turn < 150; turn++) {
    await lab.sleep(2000);
    const next = await read(lab, resources.certificates, space, name);
    if (conditionOf(next, 'Issuing')?.status === 'True') continue;
    if (next.status?.notAfter !== before) return;
    const failure = conditionOf(next, 'Ready');
    if (next.status?.lastFailureTime)
      throw new HostError('service', failure?.message ?? 'The certificate was not renewed');
  }
  throw new HostError('timeout', 'The certificate was not renewed within 5 minutes');
}
