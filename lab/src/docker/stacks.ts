import { inParallel } from '../wait.ts';
import { inside, tryEngine } from './host.ts';

export async function startStacks(stacks: string[]): Promise<void> {
  if ((await tryEngine(['network', 'inspect', 'proxy'])).code !== 0) await tryEngine(['network', 'create', 'proxy']);
  await inParallel(stacks, 5, async (stack) => {
    await inside(['docker', 'compose', '-f', `/opt/stacks/${stack}/compose.yaml`, 'up', '-d', '--pull', 'missing'], {
      seconds: 600,
    });
  });
}
