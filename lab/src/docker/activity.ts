import { join } from 'node:path';
import { networkName } from '../network.ts';
import { labDir, named, stateFile } from '../paths.ts';
import { attempt, docker } from '../shell.ts';

const container = named('activity');

export async function startActivity(): Promise<void> {
  await stopActivity();
  await docker([
    'run',
    '-d',
    '--name',
    container,
    '--network',
    networkName,
    '--restart',
    'on-failure',
    '--memory',
    '200m',
    '--security-opt',
    'label=disable',
    '--user',
    String(process.getuid!()),
    '-v',
    `${join(labDir, 'src')}:/src:ro`,
    '-v',
    `${stateFile}:/lab.json:ro`,
    'public.ecr.aws/docker/library/node:26-alpine',
    'node',
    '--max-old-space-size=64',
    '/src/activity/main.ts',
  ]);
}

export async function stopActivity(): Promise<void> {
  await attempt('docker', ['rm', '-f', container]);
}
