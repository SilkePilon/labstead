import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nodes, vm } from '../../lab/src/k3s/nodes.ts';
import { dockerIn } from '../../lab/src/vm.ts';
import {
  apply,
  askArgo,
  dropFromGit,
  dropLeftovers,
  inGit,
  kubectl,
  lastCommit,
  maybeKubectl,
  mergePull,
  openPulls,
  putInGit,
} from './forge.ts';
import { readLab, run, whyIdle } from './lab.ts';
import { imageOf, mockAddress, publish, REGISTRY } from './registry.ts';
import { UpdatesSite } from './site.ts';

const idle = (await whyIdle('docker', 'k3s')) || (process.env.UPDATES_SKIP_K3S ? 'Left out with UPDATES_SKIP_K3S' : '');
const SPACE = 'labstead-updates';
const word = `updates-${Date.now().toString(36)}`;
const fleet = `labstead-${word}`;
const manifest = `apps/${fleet}/deployment.yaml`;
const boot = `bootstrap/${fleet}.yaml`;
const release = 'labstead-updates-podinfo';

const deployment = (name: string, image: string, space?: string) => `# ${name} of this home
apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${name}${space ? `\n  namespace: ${space}` : ''}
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
          image: ${image} # installed by hand
          readinessProbe:
            httpGet: { path: /, port: 8080 }
            periodSeconds: 1
`;
const argo = () => `apiVersion: argoproj.io/v1alpha1
kind: Application
metadata:
  name: ${fleet}
  namespace: argocd
  finalizers: [resources-finalizer.argocd.argoproj.io]
spec:
  project: default
  source:
    repoURL: ${readLab().git!.networkUrl}/alex/homelab.git
    targetRevision: main
    path: apps/${fleet}
  destination: { server: https://kubernetes.default.svc, namespace: ${SPACE} }
  syncPolicy:
    automated: { prune: true, selfHeal: true }
`;
const trustRegistry = () =>
  Promise.all(
    nodes.map(({ name }) => {
      const folder = `/var/lib/rancher/k3s/agent/etc/containerd/certs.d/${REGISTRY}`;
      const text = `[host."https://${mockAddress()}:${REGISTRY.split(':')[1]}"]\n  capabilities = ["pull", "resolve"]\n  skip_verify = true\n`;
      return dockerIn(vm, [
        'exec',
        name,
        'sh',
        '-c',
        `mkdir -p '${folder}' && printf '%s' '${text}' > '${folder}/hosts.toml'`,
      ]);
    }),
  );
const imageNow = (name: string) =>
  kubectl(
    '-n',
    SPACE,
    'get',
    'deployment',
    name,
    '-o',
    'jsonpath={.spec.template.spec.containers[0].image} {.status.readyReplicas}',
  );

describe.skipIf(idle)(`updates on Kubernetes${idle && `. ${idle}`}`, () => {
  const site = new UpdatesSite({
    plugins: ['kubernetes', 'argocd', 'forgejo'],
    hosts: ['ghcr.io', 'artifacthub.io', 'stefanprodan.github.io'],
  });
  const appOf = (name: string, when: (app: Record<string, unknown>) => boolean = () => true) =>
    site
      .until(
        `app ${name}`,
        () => {
          const found = site.view
            .list('items:app')
            .find((one) => String(one.name).toLowerCase().replaceAll(' ', '-') === name && when(one));
          return found?.id;
        },
        120_000,
      )
      .catch((fault) => {
        const near = site.view
          .list('items:app')
          .filter((one) => String(one.id).includes(name) || String(one.name).toLowerCase().includes(name.slice(-8)));
        const links = site.view
          .list('connections')
          .map(({ plugin, state, fault: why }) => `${plugin} ${state} ${why ?? ''}`);
        throw new Error(`${fault.message.split('\n')[0]}\n${JSON.stringify(near, null, 1)}\n${links.join('\n')}`);
      });

  beforeAll(async () => {
    await dropLeftovers('labstead-updates-');
    await Promise.all([
      trustRegistry(),
      publish('bare', '1.0.0').then(() => publish('bare', '1.0.1')),
      publish('fleet', '1.0.0').then(() => publish('fleet', '1.0.1')),
      maybeKubectl('create', 'namespace', SPACE),
    ]);
    await Promise.all([
      apply(deployment('bare', imageOf('bare', '1.0.0'), SPACE)),
      putInGit(manifest, deployment(fleet, imageOf('fleet', '1.0.0')))
        .then(() => putInGit(boot, argo()))
        .then(askArgo),
      run('helm', [
        ...[
          '--kubeconfig',
          readLab().k3s!.kubeconfig,
          'upgrade',
          '--install',
          release,
          'oci://ghcr.io/stefanprodan/charts/podinfo',
        ],
        ...['--version', '6.13.0', '-n', SPACE, '--set', 'resources.requests.memory=16Mi', '--set', 'replicaCount=1'],
      ]),
      site.open(),
    ]);
    const { git, k3s } = readLab();
    await site.owner.call('plugins.settings', {
      id: 'kubernetes',
      settings: { charts: 'podinfo=oci://ghcr.io/stefanprodan/charts' },
    });
    await Promise.all([
      site.connect('kubernetes', { kubeconfig: readFileSync(k3s!.kubeconfig, 'utf8') }),
      site.connect('forgejo', { address: git!.url, token: git!.token }),
    ]);
    await site.owner.call('plugins.turn', { id: 'argocd', on: true });
  }, 180_000);
  afterAll(async () => {
    await site.close();
    for (const path of [boot, manifest]) await dropFromGit(path);
    await askArgo();
    await maybeKubectl('-n', 'argocd', 'delete', 'application', fleet, '--wait=false');
    await maybeKubectl('delete', 'namespace', SPACE, '--wait=false');
  }, 90_000);

  it('updates an app that is not in git directly', async () => {
    const id = await appOf('bare');
    await site.check(id);
    expect(await site.offer(id, '1.0.1')).toMatchObject({ installed: '1.0.0', size: 'patch', grade: 'ok' });
    await site.install({ ids: [id], when: 'now' });
    expect((await site.ended(id))[0]).toMatchObject({ state: 'installed', undo: true });
    expect(await imageNow('bare')).toBe(`${imageOf('bare', '1.0.1')} 1`);
  });

  it('updates a chart', async () => {
    const id = await appOf(release, ({ chart }) => Boolean(chart));
    await site.check(id);
    const offer = await site.offer(id);
    expect(offer).toMatchObject({ type: 'chart', installed: '6.13.0', files: [{ path: expect.any(String) }] });
    await site.install({ ids: [offer.id], when: 'now' });
    expect((await site.ended(id))[0]).toMatchObject({ state: 'installed', available: offer.available });
    expect(
      await kubectl('-n', SPACE, 'get', 'deployment', release, '-o', 'jsonpath={.metadata.labels.helm\\.sh/chart}'),
    ).toBe(`podinfo-${offer.available}`);
  });

  it('updates an app of Argo CD with a commit, then with a pull request', async () => {
    const id = await appOf(fleet, ({ gitops, file, state }) => Boolean(gitops && file) && state === 'running');
    await site.owner.call('settings.save', { save: 'commit' });
    await site.check(id);
    expect(await site.offer(id, '1.0.1')).toMatchObject({ installed: '1.0.0', files: [{ path: manifest }] });
    await site.install({ ids: [id], when: 'now' });
    const [first] = await site.ended(id);
    expect(first).toMatchObject({ state: 'installed' });
    expect(first!.steps.map(({ id: step, state }) => `${step} ${state}`)).toEqual([
      'write done',
      'sync done',
      'start done',
      'verify done',
    ]);
    expect(await inGit(manifest)).toContain(`image: ${imageOf('fleet', '1.0.1')} # installed by hand`);
    expect(await lastCommit(manifest)).toMatch(/^Update .* to 1\.0\.1/);

    await publish('fleet', '1.1.0');
    await site.owner.call('settings.save', { save: 'pull' });
    await site
      .until(
        'offer of 1.1.0',
        async () => {
          await site.check(id).catch(() => undefined);
          return site.waiting(id)?.available === '1.1.0';
        },
        20_000,
      )
      .catch(() => undefined);
    await site.offer(id, '1.1.0');
    await site.install({ ids: [id], when: 'now' });
    const [pull] = await site.until('pull request', async () => {
      const list = await openPulls('1.1.0');
      return list.length > 0 && list;
    });
    expect(site.waiting(id)).toMatchObject({ state: 'installing' });
    expect(await imageNow(fleet)).toBe(`${imageOf('fleet', '1.0.1')} 1`);
    await mergePull(pull!.number);
    expect((await site.ended(id, 2))[0]).toMatchObject({ state: 'installed', available: '1.1.0' });
    expect(await imageNow(fleet)).toBe(`${imageOf('fleet', '1.1.0')} 1`);
  }, 400_000);
});
