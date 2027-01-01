import type { SetupFault, SetupFile } from '@labstead/sdk';
import { describe, expect, test } from 'vitest';
import { kubeconfig, openCluster } from './cluster.ts';
import { changed, MB, using } from './settings.ts';

describe.skipIf(!kubeconfig)('settings without git', { timeout: 200_000 }, () => {
  const at = using(() => openCluster());

  test('reads the settings and says what is locked', async () => {
    const { setup, locks, machineLocks } = await at.read('tools/notes');
    expect(setup).toMatchObject({
      memory: 64 * MB,
      reserved: 16 * MB,
      cpu: 0.5,
      wait: 30_000,
      replicas: 1,
      machines: ['one', 'three', 'two'],
      variables: [
        { name: 'LANGUAGE', value: 'en' },
        { name: 'PASSWORD', secret: 'notes, password' },
      ],
      storage: [{ id: 'tools/notes-data', path: '/data', grows: false }],
    });
    expect(locks).toMatchObject({
      replicas: 'Its volume allows one writer',
      storage: 'Volumes of local-path cannot be expanded',
    });
    expect(Object.values(machineLocks!)).toHaveLength(2);
    expect((await at.read('kube-system/traefik')).locks).toMatchObject({ image: expect.stringContaining('HelmChart') });
  });

  test('shows the value of a secret only when asked', async () => {
    expect(
      await at.cluster.call('setup.reveal', { item: at.cluster.item('app', 'tools/notes'), name: 'PASSWORD' }),
    ).toBe('not-a-real-password');
  });

  test('changes a workload and waits until it runs', async () => {
    const memory = ((await at.read('tools/notes')).setup.memory === 64 * MB ? 80 : 64) * MB;
    const variables = [
      { name: 'LANGUAGE', value: 'nl' },
      { name: 'PASSWORD', secret: 'notes, password' },
      { name: 'COLOR', value: 'true' },
    ];
    const files = await at.plan('tools/notes', { memory, variables });
    expect(files.map(({ path }) => path)).toEqual(['tools/deployment-notes.yaml']);
    expect(changed(files[0]!)).toEqual(['value: nl', '- name: COLOR', 'value: "true"', `memory: ${memory / MB}Mi`]);
    await at.apply('tools/notes', { memory, variables }, files);
    const next = await at.read('tools/notes');
    expect(next.setup).toMatchObject({
      memory,
      variables: [
        { name: 'LANGUAGE', value: 'nl' },
        { name: 'PASSWORD', secret: 'notes, password' },
        { name: 'COLOR', value: 'true' },
      ],
    });
    await expect(at.apply('tools/notes', { memory }, files)).rejects.toThrow('changed by someone else');
    const back = {
      memory: 64 * MB,
      variables: [
        { name: 'LANGUAGE', value: 'en' },
        { name: 'PASSWORD', secret: 'notes, password' },
      ],
    };
    await at.apply('tools/notes', back, await at.plan('tools/notes', back));
  });

  test('finds mistakes before a file is saved', async () => {
    const item = at.cluster.item('app', 'tools/notes');
    const files = await at.cluster.call<SetupFile[]>('setup.files', { item });
    expect(files.map(({ path }) => path).sort()).toEqual([
      'tools/deployment-notes.yaml',
      'tools/ingress-notes.yaml',
      'tools/persistentvolumeclaim-notes-data.yaml',
      'tools/service-notes.yaml',
    ]);
    const { path, text } = files.find((file) => file.path.includes('deployment'))!;
    const check = (after: string) =>
      at.cluster.call<SetupFault[]>('setup.check', { item, files: [{ path, before: text, after }] });
    expect(await check(text)).toEqual([]);
    expect(await check(text.replace('memory: 64Mi', 'memory: lots'))).toMatchObject([
      { path, text: expect.stringContaining('quantities') },
    ]);
    expect(await check(`${text}\n  : [`)).toMatchObject([{ path, line: expect.any(Number) }]);
  });
});
