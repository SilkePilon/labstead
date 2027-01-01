import { download } from '../downloads.ts';
import { call } from '../http.ts';
import { readState } from '../state.ts';
import { waitFor } from '../wait.ts';
import { kubectl, ports } from './nodes.ts';

const version = 'v3.5.12';
const url = `http://127.0.0.1:${ports.argocd}`;
const unneeded = ['argocd-dex-server', 'argocd-notifications-controller', 'argocd-applicationset-controller'];

export async function installArgoCd(): Promise<void> {
  const manifest = await download(
    `https://raw.githubusercontent.com/argoproj/argo-cd/${version}/manifests/install.yaml`,
    `argocd-${version}.yaml`,
  );
  const exists = await kubectl(['get', 'namespace', 'argocd', '--ignore-not-found', '-o', 'name']);
  if (exists === '') await kubectl(['create', 'namespace', 'argocd']);
  await kubectl(['apply', '-n', 'argocd', '--server-side', '--force-conflicts', '-f', manifest]);
  await kubectl(['scale', '-n', 'argocd', '--replicas=0', ...unneeded.map((name) => `deployment/${name}`)]);
  const merge = (kind: string, name: string, patch: object) =>
    kubectl(['patch', '-n', 'argocd', kind, name, '--type', 'merge', '-p', JSON.stringify(patch)]);
  await merge('configmap', 'argocd-cmd-params-cm', { data: { 'server.insecure': 'true' } });
  await merge('configmap', 'argocd-cm', { data: { 'accounts.labstead': 'apiKey', 'timeout.reconciliation': '60s' } });
  await merge('configmap', 'argocd-rbac-cm', { data: { 'policy.csv': 'g, labstead, role:admin\n' } });
  await merge('service', 'argocd-server', {
    spec: { type: 'NodePort', ports: [{ name: 'http', port: 80, targetPort: 8080, nodePort: 30081 }] },
  });
  await kubectl(['rollout', 'restart', '-n', 'argocd', 'deployment/argocd-server']);
  await kubectl(['rollout', 'status', '-n', 'argocd', 'deployment/argocd-server', '--timeout=280s']);
  await kubectl(['rollout', 'status', '-n', 'argocd', 'deployment/argocd-repo-server', '--timeout=280s']);
}

export async function argoCdAccess(): Promise<Record<string, string>> {
  const known = (await readState()).k3s?.argocd;
  if (known?.token) return known;
  const encoded = await kubectl([
    'get',
    'secret',
    '-n',
    'argocd',
    'argocd-initial-admin-secret',
    '-o',
    'jsonpath={.data.password}',
  ]);
  const password = Buffer.from(encoded, 'base64').toString();
  const session = await waitFor(
    'Argo CD sign-in',
    90,
    async () => (await call(`${url}/api/v1/session`, { json: { username: 'admin', password }, seconds: 5 })).json.token,
  );
  const headers = { authorization: `Bearer ${session}` };
  const { token } = (await call(`${url}/api/v1/account/labstead/token`, { headers, json: { name: 'labstead' } })).json;
  return { url, networkUrl: 'http://10.77.0.20:21081', username: 'admin', password, token };
}
