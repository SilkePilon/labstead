import { HostError } from '@labstead/sdk';
import { isDesktop, isRootless } from './collect/machine.ts';
import { readRights, refused } from './engine/rights.ts';
import type { AnyLab, Info, Version } from './engine/types.ts';
import { isPodman } from './engine/version.ts';

const closed = `The Docker socket is closed for this site. Add the group of the socket to the container with group_add, or the line security_opt: ["label=disable"] on a system with SELinux`;

export async function testConnection(lab: AnyLab) {
  let version: Version;
  try {
    version = await lab.get<Version>('/version', { timeout: '20s' });
  } catch (error) {
    if (error instanceof HostError && /EACCES|permission denied/i.test(error.message))
      throw new HostError('denied', closed);
    throw error;
  }
  const rights = await readRights(lab);
  if (!rights.containers)
    throw new HostError(
      'denied',
      'The socket proxy does not allow the list of containers. Set CONTAINERS=1 and INFO=1 there',
    );
  const info = rights.info ? await lab.get<Info>('/info') : undefined;
  const engine = isPodman(version) ? 'Podman' : info && isDesktop(info) ? 'Docker Desktop' : 'Docker';
  const count = info as (Info & { ContainersRunning?: number }) | undefined;
  const cannot = refused(rights);
  if (info && (isDesktop(info) || isRootless(info)) && !cannot.includes('run')) cannot.push('run');
  return {
    name: info?.Name ?? engine,
    version: version.Version,
    about: [engine, count?.ContainersRunning === undefined ? '' : `${count.ContainersRunning} containers running`]
      .filter(Boolean)
      .join(', '),
    ...(info?.ID ? { same: info.ID } : {}),
    ...(cannot.length > 0 ? { cannot } : {}),
  };
}
