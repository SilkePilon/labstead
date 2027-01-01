import { HostError } from '@labstead/sdk/runtime';
import type { Base } from '../http/base.ts';

interface Cluster {
  server?: string;
  'certificate-authority-data'?: string;
  'certificate-authority'?: string;
  'insecure-skip-tls-verify'?: boolean;
  'tls-server-name'?: string;
}
interface User {
  token?: string;
  tokenFile?: string;
  username?: string;
  password?: string;
  'client-certificate-data'?: string;
  'client-key-data'?: string;
  'client-certificate'?: string;
  'client-key'?: string;
  exec?: { command?: string };
  'auth-provider'?: { config?: { 'id-token'?: string; 'access-token'?: string } };
}
interface Kubeconfig {
  'current-context'?: string;
  contexts?: { name: string; context: { cluster: string; user: string } }[];
  clusters?: { name: string; cluster: Cluster }[];
  users?: { name: string; user: User }[];
}

const refuse = (message: string) => new HostError('input', `Kubeconfig: ${message}`);
const fromBase64 = (data: string | undefined) => (data ? Buffer.from(data, 'base64').toString() : undefined);
const loose = 'it points to files on another computer. Use the output of: kubectl config view --raw --flatten --minify';

async function parse(text: string): Promise<Kubeconfig> {
  const { parse: read } = await import('yaml');
  let config: Kubeconfig | null = null;
  try {
    config = read(text);
  } catch {}
  if (config === null || typeof config !== 'object' || !Array.isArray(config.clusters))
    throw refuse('this is not a kubeconfig file');
  return config;
}

function readUser(user: User): Pick<Base, 'headers' | 'hidden'> {
  const provider = user['auth-provider']?.config;
  const token = user.token ?? provider?.['id-token'] ?? provider?.['access-token'];
  if (token) return { headers: async () => ({ authorization: `Bearer ${token}` }), hidden: { token } };
  if (user.username) {
    const login = Buffer.from(`${user.username}:${user.password ?? ''}`).toString('base64');
    return { headers: async () => ({ authorization: `Basic ${login}` }), hidden: { password: user.password ?? '' } };
  }
  if (user.exec)
    throw refuse(
      `the login runs the program ${user.exec.command ?? ''}, which is not here. Use a token of a service account`,
    );
  if (user.tokenFile) throw refuse(loose);
  return {};
}

export async function readKubeconfig(text: string, chosen?: string): Promise<Base> {
  const config = await parse(text);
  const wanted = chosen || config['current-context'];
  const named = config.contexts?.find(({ name }) => name === wanted);
  if (chosen && !named) throw refuse(`there is no context ${chosen} in it`);
  const context = (named ?? config.contexts?.[0])?.context;
  const cluster = config.clusters?.find(({ name }) => name === context?.cluster)?.cluster;
  const user = config.users?.find(({ name }) => name === context?.user)?.user ?? {};
  if (!cluster?.server || !URL.canParse(cluster.server)) throw refuse('there is no cluster in it');
  if (cluster['certificate-authority'] && !cluster['certificate-authority-data']) throw refuse(loose);
  if (user['client-certificate'] && !user['client-certificate-data']) throw refuse(loose);
  const ca = fromBase64(cluster['certificate-authority-data']);
  const cert = fromBase64(user['client-certificate-data']);
  const key = fromBase64(user['client-key-data']);
  const servername = cluster['tls-server-name'];
  return {
    url: new URL(cluster.server),
    tls: {
      ...(ca ? { ca } : {}),
      ...(cert ? { cert } : {}),
      ...(key ? { key } : {}),
      ...(servername ? { servername } : {}),
      ...(cluster['insecure-skip-tls-verify'] ? { anyCertificate: true } : {}),
    },
    ...readUser(cert ? { ...user, exec: undefined } : user),
  };
}
