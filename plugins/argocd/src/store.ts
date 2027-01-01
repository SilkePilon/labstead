import type { AnyLab } from '../../kubernetes/src/api/client.ts';
import { resources } from '../../kubernetes/src/api/resources.ts';
import { Reflector, type Scope } from '../../kubernetes/src/live/reflector.ts';
import { type Application, slimApplication } from './apps.ts';

const reflector = new Reflector<Application>({ resource: resources.argoApps, slim: slimApplication });
let scopes: Scope[] = [undefined];
let watching = false;

export const applications = (): Application[] => reflector.all;

async function list(lab: AnyLab): Promise<void> {
  let access = await reflector.list(lab, scopes);
  if (access === 'denied' && scopes[0] === undefined) {
    scopes = ['argocd'];
    access = await reflector.list(lab, scopes);
  }
  if (access === 'absent') throw new Error('Argo CD is not installed in this cluster');
  if (access !== 'open') throw new Error(reflector.problem ?? 'The applications cannot be read');
}

export async function ready(lab: AnyLab): Promise<Application[]> {
  for (let turn = 0; watching && reflector.listedAt === 0 && turn < 100; turn++) await lab.sleep(100);
  if (!watching || reflector.access !== 'open') await list(lab);
  return reflector.all;
}

export async function follow(lab: AnyLab, changed: () => void): Promise<void> {
  watching = true;
  try {
    await list(lab);
    changed();
    await Promise.race(scopes.map((scope) => reflector.follow(lab, scope, changed)));
  } finally {
    watching = false;
  }
}
