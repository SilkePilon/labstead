import { named } from './paths.ts';
import { attempt, docker } from './shell.ts';

export const networkName = named('lab');
export const addresses = {
  mirror: '10.77.0.5',
  docker: '10.77.0.10',
  git: '10.77.0.15',
  k3s: '10.77.0.20',
  k8s: '10.77.0.30',
  proxmox: '10.77.0.40',
  os: '10.77.0.50',
};

export async function ensureNetwork(): Promise<void> {
  const found = await attempt('docker', ['network', 'inspect', networkName]);
  if (found.code === 0) return;
  const created = await attempt('docker', [
    'network',
    'create',
    '--subnet',
    '10.77.0.0/24',
    '--ip-range',
    '10.77.0.128/25',
    networkName,
  ]);
  if (created.code !== 0 && !created.stderr.includes('already exists')) throw new Error(created.stderr.trim());
}

export async function removeNetworkWhenUnused(): Promise<void> {
  const found = await attempt('docker', ['network', 'inspect', '-f', '{{len .Containers}}', networkName]);
  if (found.code !== 0 || found.stdout.trim() !== '0') return;
  const users = await docker(['ps', '-aq', '--filter', `network=${networkName}`]);
  if (users === '') await docker(['network', 'rm', networkName]);
}
