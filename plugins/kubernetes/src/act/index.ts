import type { AnyLab } from '../api/client.ts';
import { addDebug } from '../exec/abilities.ts';
import { localId, type Target } from '../target.ts';
import { removePod, restartApp, restartPod, startApp, stopApp } from './apps.ts';
import { runJob, stopJob, suspendJob } from './jobs.ts';
import { cordon, drain, reboot, shutdown } from './machines.ts';
import { expandVolume, removeUnused, removeVolume, renewCertificate } from './storage.ts';

const on =
  <T>(run: (lab: AnyLab, item: Target) => Promise<T>) =>
  (lab: AnyLab, { item }: { item: Target }): Promise<T> =>
    run(lab, item);

const remove = (lab: AnyLab, item: Target): Promise<void> => {
  if (item.kind === 'part') return removePod(lab, item);
  return item.kind === 'volume' ? removeVolume(lab, item) : removeUnused(lab, item);
};

export const act = {
  start: on(startApp),
  stop: on((lab, item) => (item.kind === 'job' ? stopJob(lab, item) : stopApp(lab, item))),
  restart: on((lab, item) => (item.kind === 'part' ? restartPod(lab, item) : restartApp(lab, item))),
  remove: on(remove),
  debug: on(addDebug),
  run: on(runJob),
  enable: on((lab, item) => suspendJob(lab, item, false)),
  disable: on((lab, item) => suspendJob(lab, item, true)),
  pauseApps: on((lab, item) => cordon(lab, localId(lab, item), true)),
  allowApps: on((lab, item) => cordon(lab, localId(lab, item), false)),
  drain: on((lab, item) => drain(lab, localId(lab, item))),
  reboot: on(reboot),
  shutdown: on(shutdown),
  expand: (lab: AnyLab, { item, input }: { item: Target; input: { size: number } }) =>
    expandVolume(lab, item, input.size),
  renew: on(renewCertificate),
};
