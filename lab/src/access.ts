import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { labDir } from './paths.ts';
import { attempt, run } from './shell.ts';
import { waitFor } from './wait.ts';

export async function createAccess(kubeconfig: string): Promise<{ reader: string; admin: string }> {
  const input = await readFile(join(labDir, 'manifests', 'access.yaml'), 'utf8');
  await run('kubectl', ['--kubeconfig', kubeconfig, 'apply', '-f', '-'], { input });
  const tokenOf = async (account: string) => {
    const args = [
      '--kubeconfig',
      kubeconfig,
      'get',
      'secret',
      '-n',
      'labstead',
      `${account}-token`,
      '-o',
      'jsonpath={.data.token}',
    ];
    const encoded = await waitFor(`${account} token`, 30, async () => (await attempt('kubectl', args)).stdout);
    return Buffer.from(encoded, 'base64').toString();
  };
  return { reader: await tokenOf('reader'), admin: await tokenOf('admin') };
}
