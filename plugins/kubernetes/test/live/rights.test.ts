import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { kubeconfig, type OpenCluster, openCluster } from './cluster.ts';
import { kubectl } from './forge.ts';

const config = process.env.LABSTEAD_TEST_CLUSTER!;
const space = `labstead-rights-${Date.now() % 100_000}`;
const accounts = `apiVersion: v1
kind: Namespace
metadata: { name: ${space} }
---
apiVersion: v1
kind: ServiceAccount
metadata: { name: viewer, namespace: ${space} }
---
apiVersion: v1
kind: ServiceAccount
metadata: { name: corner, namespace: ${space} }
---
apiVersion: v1
kind: ServiceAccount
metadata: { name: leaving, namespace: ${space} }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata: { name: ${space}-viewer }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: view }
subjects:
  - { kind: ServiceAccount, name: viewer, namespace: ${space} }
  - { kind: ServiceAccount, name: leaving, namespace: ${space} }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: RoleBinding
metadata: { name: ${space}-corner, namespace: tools }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: edit }
subjects: [{ kind: ServiceAccount, name: corner, namespace: ${space} }]
`;

describe.skipIf(!kubeconfig)('limited rights', { timeout: 60_000 }, () => {
  const open: OpenCluster[] = [];
  const as = async (account: string, settings: Record<string, string> = {}) => {
    const token = (await kubectl(config, ['create', 'token', account, '-n', space])).trim();
    const own = kubeconfig!.replace(/client-certificate-data:.*\n\s*client-key-data:.*/, `token: ${token}`);
    const cluster = await openCluster({ config: own, settings });
    open.push(cluster);
    return cluster;
  };
  beforeAll(async () => {
    await kubectl(config, ['apply', '-f', '-'], accounts);
  });
  afterAll(async () => {
    await Promise.all(open.map((cluster) => cluster.close()));
    await kubectl(config, ['delete', 'namespace', space, '--wait=false']);
    await kubectl(config, ['delete', 'clusterrolebinding', `${space}-viewer`]);
    await kubectl(config, ['delete', 'rolebinding', `${space}-corner`, '-n', 'tools']);
  });

  test('shows what the role view allows and names the rest', async () => {
    const cluster = await as('viewer');
    const answer = (await cluster.stage.test()) as { about: string; cannot: string[] };
    expect(answer.about).toBe('Not allowed to read machines. Read only');
    expect(answer.cannot).toContain('restart');
    expect(answer.cannot).not.toContain('logs');
    const usage = await cluster.collect('usage');
    expect(usage.error).toBeUndefined();
    expect(usage.items.app!.length).toBeGreaterThan(5);
    expect(usage.items.machine).toEqual([]);
    await expect(cluster.stage.act('restart', 'tools/notes')).rejects.toMatchObject({
      code: 'denied',
      message: 'The service account may not patch deployments in tools',
    });
  });

  test('finds the one namespace it may see', async () => {
    const cluster = await as('corner', { namespaces: 'tools' });
    const { about, cannot } = (await cluster.stage.test()) as { about: string; cannot: string[] };
    expect(about).toMatch(/^Only tools\. Not allowed to read machines\./);
    expect(cannot).toContain('reboot');
    expect(cannot).not.toContain('restart');
    const { items, error } = await cluster.collect('usage');
    expect(error).toBeUndefined();
    expect(items.app!.map(({ id }) => id)).toEqual(expect.arrayContaining(['tools/notes']));
    expect(items.app!.every(({ id }) => String(id).startsWith('tools/'))).toBe(true);
  });

  test('says so when the token stops working', async () => {
    const cluster = await as('leaving');
    cluster.watch();
    expect((await cluster.collect('usage')).error).toBeUndefined();
    await kubectl(config, ['delete', 'serviceaccount', 'leaving', '-n', space]);
    await expect
      .poll(async () => ((await cluster.collect('usage')).error as { code?: string } | undefined)?.code, {
        timeout: 40_000,
        interval: 2000,
      })
      .toBe('login');
  });
});
