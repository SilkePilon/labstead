import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import type { Task } from '@labstead/protocol';
import type { app } from '@labstead/sdk';
import { expect, vi } from 'vitest';
import { startTest } from '../kit/server.ts';
import { base64, forgejo, lab, partsWith } from './lab.ts';

export const MIB = 1024 ** 2;
const files = '/repos/alex/homelab/contents';
const run = promisify(execFile);

const manifestOf = (name: string) => `# Small test app
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${name}
spec:
  replicas: 1
  selector:
    matchLabels: { app: ${name} }
  template:
    metadata:
      labels: { app: ${name} }
    spec:
      terminationGracePeriodSeconds: 1
      containers:
        - name: web
          image: ghcr.io/traefik/whoami:v1.11.0
          env:
            - name: WHOAMI_NAME
              value: one # shown on the page
          resources:
            limits:
              memory: 64Mi
`;
const argoOf = (name: string) => `apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: ${name}
  namespace: argocd
  finalizers: [resources-finalizer.argocd.argoproj.io]
spec:
  project: default
  source:
    repoURL: ${lab.git.networkUrl}/alex/homelab.git
    targetRevision: main
    path: apps/${name}
  destination: { server: https://kubernetes.default.svc, namespace: tools }
  syncPolicy:
    automated: { prune: true, selfHeal: true }
`;
const push = async (body: object) => {
  for (let attempt = 1; ; attempt++) {
    try {
      return await forgejo('POST', files, body);
    } catch (error) {
      if (attempt === 8 || !String(error).includes('cannot lock ref')) throw error;
      await new Promise((done) => setTimeout(done, attempt * 150));
    }
  }
};
const askArgo = () =>
  run(
    'kubectl',
    [
      ...['--kubeconfig', lab.k3s.kubeconfig, '--request-timeout', '20s', '-n', 'argocd'],
      ...['annotate', 'application', 'homelab', 'argocd.argoproj.io/refresh=normal', '--overwrite'],
    ],
    { timeout: 30_000 },
  );

export const openManaged = async (word: string) => {
  const name = `git-test-${word}-${Date.now().toString(36)}`;
  const path = `apps/${name}/deployment.yaml`;
  const boot = `bootstrap/${name}.yaml`;
  const manifest = manifestOf(name);
  const create = { operation: 'create', path, content: base64(manifest) };
  const remove = async () => {
    for (const file of [boot, path]) {
      const found = await forgejo('GET', `${files}/${file}`).catch(() => undefined);
      if (found) await forgejo('DELETE', `${files}/${file}`, { sha: found.sha, message: `chore: remove ${name}` });
    }
    await askArgo();
  };
  const [server] = await Promise.all([
    partsWith('kubernetes', 'argocd', 'forgejo').then((parts) => startTest({}, { parts })),
    push({
      branch: 'main',
      message: `feat: add ${name}`,
      files: [create, { operation: 'create', path: boot, content: base64(argoOf(name)) }],
    }).then(askArgo),
  ]);
  const appNow = () =>
    server.core.items.all<typeof app>('app').find((one) => one.name.toLowerCase().replaceAll(' ', '-') === name);
  try {
    const owner = await server.owner();
    const kubeconfig = readFileSync(lab.k3s.kubeconfig, 'utf8');
    await Promise.all([
      owner.call('connections.save', { plugin: 'kubernetes', fields: { kubeconfig } }),
      owner.call('connections.save', { plugin: 'forgejo', fields: { address: lab.git.url, token: lab.git.token } }),
    ]);
    await owner.call('plugins.turn', { id: 'argocd', on: true });
    const hurry = setInterval(() => {
      for (const { id } of server.core.plugins.connections()) server.core.plugins.refresh(id, { kind: 'app' });
    }, 5000);
    await vi
      .waitUntil(() => appNow()?.state === 'running' && appNow()?.gitops && appNow()?.file, {
        timeout: 60_000,
        interval: 300,
      })
      .finally(() => clearInterval(hurry));
    return {
      server,
      owner,
      appNow,
      path,
      manifest,
      id: appNow()!.id,
      inGit: async () => Buffer.from((await forgejo('GET', `${files}/${path}`)).content, 'base64').toString(),
      async finished(task: Pick<Task, 'id'>) {
        const done = await server.core.tasks.wait(task.id);
        expect(done.fault).toBeUndefined();
        return done;
      },
      async close() {
        await server.clean();
        await remove();
      },
    };
  } catch (error) {
    const states = server.core.plugins.connections().map(({ plugin, state, fault }) => ({ plugin, state, fault }));
    console.error(JSON.stringify({ states, app: appNow() ?? 'unknown', lines: server.lines }, null, 1));
    await server.clean();
    await remove();
    throw error;
  }
};
export type Managed = Awaited<ReturnType<typeof openManaged>>;
