import { beforeEach, describe, expect, test } from 'vitest';
import { DAY, HOUR } from '../../src/updates/clock.ts';
import { Busy } from '../../src/updates/registry/gate.ts';
import type { Found } from '../../src/updates/types.ts';
import { trackerOn, wantedChart, wantedImage } from './tools.ts';
import { createWorld, type World } from './world.ts';

let world: World;
beforeEach(() => {
  world = createWorld();
});
const brief = ({ offers }: Found) =>
  offers.map(({ lane, installed, available, size }) => `${lane} ${installed} ${available} ${size}`);

describe('images', () => {
  test('offers the newest of both lanes with notes, size and date', async () => {
    world.image('docker.io/vaultwarden/server', {
      '1.36.0': { at: '2026-10-01T00:00:00Z' },
      '1.36.1': { at: '2026-12-31T00:00:00Z', size: 72_000_000 },
      '2.0.0': { at: '2026-12-30T00:00:00Z' },
      latest: { salt: '2.0.0', at: '2026-12-30T00:00:00Z' },
    });
    world.releases.set('dani-garcia/vaultwarden', [
      { tag: '2.0.0', body: '## Breaking changes\n- The admin page moved' },
      { tag: '1.36.1', body: '## Security\n- Fixes CVE-2026-1234 (**High**, 8.1)' },
      { tag: '1.36.0' },
    ]);
    const { tracker } = trackerOn(world);
    const found = await tracker.check(wantedImage('vaultwarden/server:1.36.0'), {});
    expect(brief(found)).toEqual(['small 1.36.0 1.36.1 patch', 'major 1.36.0 2.0.0 major']);
    const [small, major] = found.offers;
    expect(small!.images[0]).toMatchObject({
      image: 'vaultwarden/server:1.36.1',
      archs: ['amd64', 'arm64'],
      download: 72_000_000,
    });
    expect(small!.notes!.signals).toMatchObject({ fixes: ['CVE-2026-1234'], severity: 'high' });
    expect(major!.notes!.signals.breaking).toEqual(['The admin page moved']);
  });
  test('needs one request per check after the first one on Docker Hub', async () => {
    world.image('docker.io/vaultwarden/server', ['1.36.0']);
    world.releases.set('dani-garcia/vaultwarden', []);
    const { tracker, clock } = trackerOn(world);
    const wanted = wantedImage('vaultwarden/server:1.36.0');
    const first = await tracker.check(wanted, {});
    clock.time += 12 * HOUR;
    world.asked.length = 0;
    await tracker.check(wanted, {}, first);
    expect(world.asked.filter((line) => line.includes('docker'))).toHaveLength(1);
  });
  test('starts after the installed tag on GHCR and goes on from there', async () => {
    world.image('ghcr.io/acme/tool', ['v9.9.9', 'v1.0.0', 'v1.0.1', 'v1.1.0']);
    const { tracker, clock } = trackerOn(world);
    const wanted = wantedImage('ghcr.io/acme/tool:v1.0.0');
    const first = await tracker.check(wanted, {});
    expect(brief(first)).toEqual(['small 1.0.0 1.1.0 minor']);
    world.image('ghcr.io/acme/tool', ['v1.2.0']);
    clock.time += 12 * HOUR;
    expect(brief(await tracker.check(wanted, {}, first))).toEqual(['small 1.0.0 1.2.0 minor']);
    world.images.get('ghcr.io/acme/tool')!.delete('v1.1.0');
    world.image('ghcr.io/acme/tool', ['v1.3.0']);
    clock.time += 12 * HOUR;
    expect(brief(await tracker.check(wanted, {}, first))).toEqual(['small 1.0.0 1.3.0 minor']);
  });
  test('takes an older release when the newest has no build for the machine', async () => {
    world.image('quay.io/acme/tool', { '1.0.0': {}, '1.1.0': {}, '1.2.0': { archs: ['amd64'] } });
    const { tracker } = trackerOn(world);
    expect(brief(await tracker.check(wantedImage('quay.io/acme/tool:1.0.0'), {}))).toEqual(['small 1.0.0 1.1.0 minor']);
  });
  test('reports the newest when no release fits the machine', async () => {
    world.image('quay.io/acme/tool', { '1.0.0': {}, '1.2.0': { archs: ['amd64'] } });
    const { tracker } = trackerOn(world);
    const found = await tracker.check(wantedImage('quay.io/acme/tool:1.0.0'), {});
    expect(found.offers[0]).toMatchObject({ available: '1.2.0', images: [{ archs: ['amd64'] }] });
  });
  test('leaves out a release that GitHub marks as a pre-release', async () => {
    world.image('ghcr.io/acme/tool', ['1.0.0', '1.1.0', '1.2.0']);
    world.releases.set('acme/tool', [{ tag: 'v1.2.0', preview: true }, { tag: 'v1.1.0' }, { tag: 'v1.0.0' }]);
    const { tracker } = trackerOn(world);
    const wanted = wantedImage('ghcr.io/acme/tool:1.0.0');
    expect(brief(await tracker.check(wanted, {}))).toEqual(['small 1.0.0 1.1.0 minor']);
    expect(brief(await tracker.check(wanted, { pre: true }))).toEqual(['small 1.0.0 1.2.0 minor']);
  });
  test('stays at the version the project calls latest', async () => {
    world.image('docker.io/n8nio/n8n', { '3.7.5': {}, '3.7.9': {}, '3.8.5': {}, latest: { salt: '3.7.9' } });
    world.releases.set('n8n-io/n8n', []);
    const { tracker } = trackerOn(world);
    expect(brief(await tracker.check(wantedImage('n8nio/n8n:3.7.5'), {}))).toEqual(['small 3.7.5 3.7.9 patch']);
  });
  test('ignores an old date tag that looks like a major release', async () => {
    world.image('quay.io/acme/tool', {
      '1.5.0': { at: '2026-06-01T00:00:00Z' },
      '14.3.9': { at: '2019-01-01T00:00:00Z' },
    });
    const { tracker } = trackerOn(world);
    expect((await tracker.check(wantedImage('quay.io/acme/tool:1.5.0'), {})).offers).toEqual([]);
  });
  test('moves images of one app together', async () => {
    world.image('ghcr.io/immich-app/immich-server', ['v2.10.1', 'v2.10.2', 'v2.11.0']);
    world.image('ghcr.io/immich-app/immich-machine-learning', ['v2.10.1', 'v2.10.2']);
    const { tracker } = trackerOn(world);
    const wanted = wantedImage([
      'ghcr.io/immich-app/immich-server:v2.10.1',
      'ghcr.io/immich-app/immich-machine-learning:v2.10.1',
    ]);
    const found = await tracker.check(wanted, {});
    expect(brief(found)).toEqual(['small 2.10.1 2.10.2 patch']);
    expect(found.offers[0]!.images).toHaveLength(2);
    expect(found.offers[0]!.oneway).toBe(true);
  });
  test('names the versions behind a moving tag', async () => {
    const label = (version: string) => ({
      labels: {
        'org.opencontainers.image.version': version,
        'org.opencontainers.image.source': 'https://github.com/acme/tool',
      },
    });
    world.image('ghcr.io/acme/tool', { latest: label('1.4.0') });
    const before = world.digestOf('ghcr.io/acme/tool', 'latest');
    world.image('ghcr.io/acme/tool', { latest: { ...label('1.5.0'), salt: 'new' } });
    world.releases.set('acme/tool', [{ tag: 'v1.5.0', body: '- Faster scans of large folders' }]);
    const { tracker } = trackerOn(world);
    const found = await tracker.check(wantedImage(`ghcr.io/acme/tool:latest@${before}`), {});
    expect(brief(found)).toEqual(['small 1.4.0 1.5.0 minor']);
    expect(found).toMatchObject({ tracking: 'digest', installed: '1.4.0' });
    expect(found.offers[0]!.notes!.text).toEqual(['Faster scans of large folders']);
  });
  test('accepts the digest of one processor as the same image', async () => {
    world.image('ghcr.io/acme/tool', { latest: {} });
    const { oci, tracker } = trackerOn(world);
    const { builds } = await oci.manifest(wantedImage('ghcr.io/acme/tool').images[0]!.ref, 'latest');
    const found = await tracker.check(wantedImage(`ghcr.io/acme/tool:latest@${builds[1]!.digest}`), {});
    expect(found.offers).toEqual([]);
  });
  test('finds settings that the new image no longer has', async () => {
    world.image('ghcr.io/acme/tool', {
      '1.0.0': { env: ['PATH', 'OLD_NAME'] },
      '1.1.0': { env: ['PATH', 'NEW_NAME'] },
    });
    const { tracker } = trackerOn(world);
    expect((await tracker.check(wantedImage('ghcr.io/acme/tool:1.0.0'), {})).offers[0]!.lostEnv).toEqual(['OLD_NAME']);
  });
});

describe('trouble', () => {
  test('a dropped connection never turns a safe registry into an open one', async () => {
    world.image('registry.home.internal/team/app', ['1.0.0', '1.0.1']);
    const { tracker, oci } = trackerOn(world);
    await tracker.check(wantedImage('registry.home.internal/team/app:1.0.0'), {});
    let drops = 1;
    world.asked.length = 0;
    world.drop = () => drops-- > 0;
    await oci.tags(wantedImage('registry.home.internal/team/app:1.0.0').images[0]!.ref);
    expect(world.asked.every((line) => line.includes('https://'))).toBe(true);
    expect(world.asked).toHaveLength(2);
  });
  test('a block by Docker Hub pauses for hours and removes nothing', async () => {
    world.image('docker.io/vaultwarden/server', ['1.36.0', '1.36.1']);
    world.releases.set('dani-garcia/vaultwarden', []);
    const { tracker, clock, gate } = trackerOn(world);
    const wanted = wantedImage('vaultwarden/server:1.36.0');
    const first = await tracker.check(wanted, {});
    clock.time += 12 * HOUR;
    world.pages.set('hub.docker.com', () => ({
      status: 403,
      body: { errors: [{ code: 'DENIED', message: 'Request blocked.' }] },
    }));
    await expect(tracker.check(wanted, {}, first)).rejects.toBeInstanceOf(Busy);
    expect(gate.pausedUntil('registry-1.docker.io') - clock.time).toBeGreaterThanOrEqual(2 * HOUR);
    world.asked.length = 0;
    await expect(tracker.check(wanted, {}, first)).rejects.toBeInstanceOf(Busy);
    expect(world.asked).toEqual([]);
  });
  test('an image counts as removed after a day, not at once', async () => {
    world.image('quay.io/acme/tool', ['1.0.0']);
    const { tracker, clock } = trackerOn(world);
    const wanted = wantedImage('quay.io/acme/tool:1.0.0');
    const first = await tracker.check(wanted, {});
    world.images.clear();
    const second = await tracker.check(wanted, {}, first);
    expect(second.held).toBe('Not found in the registry');
    expect(second.retired).toBeUndefined();
    clock.time += DAY;
    expect((await tracker.check(wanted, {}, second)).retired).toEqual({ text: 'Removed', note: 'quay.io/acme/tool' });
  });
  test('an image that was built at home is not called removed', async () => {
    const { tracker, clock } = trackerOn(world);
    const wanted = wantedImage('my-site:1.0.0');
    const first = await tracker.check(wanted, {});
    clock.time += 2 * DAY;
    expect((await tracker.check(wanted, {}, first)).retired).toBeUndefined();
  });
  test('tells that a project was archived', async () => {
    world.image('docker.io/containrrr/watchtower', { latest: {} });
    world.releases.set('containrrr/watchtower', []);
    world.archived.add('containrrr/watchtower');
    const { tracker } = trackerOn(world);
    const digest = world.digestOf('docker.io/containrrr/watchtower', 'latest');
    expect((await tracker.check(wantedImage(`containrrr/watchtower:latest@${digest}`), {})).retired).toEqual({
      text: 'Archived',
      note: 'github.com/containrrr/watchtower',
    });
  });
  test('reads on Docker Hub that an image is deprecated', async () => {
    world.image('docker.io/temporalio/auto-setup', ['1.29.7']);
    world.releases.set('temporalio/temporal', []);
    world.about.set('docker.io/temporalio/auto-setup', 'This image is no longer maintained.');
    const { tracker } = trackerOn(world);
    expect((await tracker.check(wantedImage('temporalio/auto-setup:1.29.7'), {})).retired?.text).toBe('Deprecated');
  });
});

describe('charts', () => {
  const index = `apiVersion: v1
entries:
  other:
  - version: 9.9.9
  longhorn:
  - annotations:
      artifacthub.io/changes: |
        - kind: fixed
          description: Nodes can be removed again
    appVersion: v1.13.1
    created: "2026-12-15T00:32:54Z"
    kubeVersion: '>=1.34.0-0'
    name: longhorn
    version: 1.13.1
  - appVersion: v1.12.2
    version: 1.12.2
  - appVersion: v1.12.0
    version: 1.12.0
  zebra:
  - version: 1.0.0
`;
  test('reads a repository and takes one minor version at a time for Longhorn', async () => {
    world.pages.set('charts.example.com/index.yaml', () => ({ body: index }));
    const { tracker } = trackerOn(world);
    const one = await tracker.check(wantedChart('longhorn', 'https://charts.example.com', '1.12.2'), {});
    expect(brief(one)).toEqual(['small 1.12.2 1.13.1 minor']);
    expect(one.offers[0]).toMatchObject({
      chart: { version: '1.13.1', kube: '>=1.34.0-0' },
      oneway: true,
      notes: { text: ['Nodes can be removed again'] },
    });
  });
  test('asks only if something changed', async () => {
    world.pages.set('charts.example.com/index.yaml', (request) =>
      request.headers.get('if-none-match') === '"a"' ? { status: 304 } : { body: index, headers: { etag: '"a"' } },
    );
    const { tracker } = trackerOn(world);
    const wanted = wantedChart('longhorn', 'https://charts.example.com', '1.12.0');
    const first = await tracker.check(wanted, {});
    expect(await tracker.check(wanted, {}, first)).toBe(first);
  });
  test('says when the repository is unknown', async () => {
    const { tracker } = trackerOn(world);
    world.pages.set('artifacthub.io', () => ({ body: { packages: [] } }));
    expect((await tracker.check(wantedChart('mystery', '', '1.0.0'), {})).held).toBe('Chart repository unknown');
  });
});
