import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

interface Lab {
  docker: { api: { tcp: string; socket: string }; secrets: Record<string, string> };
  k3s: { kubeconfig: string; api: string; tokens: { reader: string; admin: string } };
  os: { username: string; privateKey: string; machines: Record<string, { address: string; port: number }> };
}

const file = join(process.env.LAB_CACHE ?? join(homedir(), '.cache', 'labstead'), 'lab.json');

export const wanted = Boolean(process.env.LABSTEAD_LAB) && existsSync(file);
export const kubeconfigFile = (): string => process.env.LABSTEAD_KUBECONFIG ?? lab.k3s?.kubeconfig ?? '';
export const lab: Lab = wanted ? JSON.parse(readFileSync(file, 'utf8')) : ({} as Lab);
