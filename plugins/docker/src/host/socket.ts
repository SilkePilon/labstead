import type { Unit } from '../apps/unit.ts';
import { said } from '../engine/errors.ts';
import type { AnyLab, HostConfig } from '../engine/types.ts';
import { createHelper, removeContainer } from './helper.ts';

let known: string | undefined;

const usual = [
  '/var/run/docker.sock',
  '/run/podman/podman.sock',
  ...[1000, 1001, 1002].flatMap((user) => [`/run/user/${user}/docker.sock`, `/run/user/${user}/podman/podman.sock`]),
];

export const socketMount = (source: string): NonNullable<HostConfig['Mounts']>[number] => ({
  Type: 'bind',
  Source: source,
  Target: '/var/run/docker.sock',
});

export async function findSocket(lab: AnyLab, units: Unit[], image: string): Promise<string> {
  if (known) return known;
  const mounted = units.flatMap(({ details }) =>
    (details?.Mounts ?? [])
      .filter(({ Destination }) => /(docker|podman)\.sock$/.test(Destination))
      .map(({ Source }) => Source),
  );
  for (const source of new Set([...mounted, ...usual])) {
    try {
      const id = await createHelper(lab, {
        use: 'socket',
        image,
        cmd: ['true'],
        minutes: 1,
        host: { Mounts: [socketMount(source)] },
      });
      await removeContainer(lab, id);
      known = source;
      return source;
    } catch (error) {
      if (!/does not exist|no such file/i.test(said(error))) throw error;
    }
  }
  throw new Error('The Docker socket of the machine was not found, so Compose cannot run there');
}
