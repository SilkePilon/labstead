import { readFile } from 'node:fs/promises';
import { HostError } from '@labstead/sdk/runtime';
import type { Base } from '../http/base.ts';
import { readAddress, showPlace } from '../net/addresses.ts';
import type { Link } from '../types.ts';
import { readKubeconfig } from './kubeconfig.ts';

const usualFolder = '/var/run/secrets/kubernetes.io/serviceaccount';
export const caFile = `${usualFolder}/ca.crt`;
const TOKEN_MS = 60_000;

function withToken(token: string) {
  return { headers: async () => ({ authorization: `Bearer ${token}` }), hidden: { token } };
}

export async function insideCluster(folder = usualFolder, tokenMs = TOKEN_MS): Promise<Base> {
  const { KUBERNETES_SERVICE_HOST: host, KUBERNETES_SERVICE_PORT: port = '443' } = process.env;
  const { LABSTEAD_KUBECONFIG: file } = process.env;
  if (file) {
    const text = await readFile(file, 'utf8').catch(() => {
      throw new HostError('missing', `The file ${file} cannot be read`);
    });
    return readKubeconfig(text);
  }
  if (!host) throw new HostError('missing', 'The site does not run in a Kubernetes cluster');
  const read = async (name: string) => (await readFile(`${folder}/${name}`, 'utf8')).trim();
  const ca = await read('ca.crt').catch(() => {
    throw new HostError('missing', 'The pod has no service account');
  });
  let token = { value: '', until: 0 };
  return {
    url: new URL(`https://${showPlace(host, Number(port))}`),
    tls: { ca },
    headers: async () => {
      if (token.until < Date.now()) token = { value: await read('token'), until: Date.now() + tokenMs };
      return { authorization: `Bearer ${token.value}` };
    },
  };
}

export async function kubernetesBase({ address, fields }: Link): Promise<Base> {
  if (fields.kubeconfig) return readKubeconfig(fields.kubeconfig, fields.context);
  if (!address) return insideCluster();
  const read = readAddress(address, 'https');
  if (!read?.host) throw new HostError('input', 'The address of the cluster is not complete');
  const secure = read.scheme !== 'http';
  return {
    url: new URL(`${secure ? 'https' : 'http'}://${showPlace(read.host, read.port ?? 6443)}${read.path}`),
    tls: fields.ca ? { ca: fields.ca } : {},
    ...(fields.token ? withToken(fields.token.trim()) : {}),
  };
}
