import type { AppPlan, Change, Json } from '@labstead/sdk';
import { steps } from './flow.ts';
import type { AppSpec } from './homes/types.ts';
import { type Story, sayingOf } from './said.ts';
import { textOf } from './settings.ts';
import { fileOf, imageOf } from './versions.ts';
import type { DemoLab, World } from './world.ts';

function specFrom(world: World, plan: AppPlan, machine: string | undefined): AppSpec {
  const [main, ...others] = plan.services;
  if (!main) throw new Error('The app has no services');
  const split = (image: string): [string, string] => {
    const at = image.lastIndexOf(':');
    const [name, tag] = at > image.lastIndexOf('/') ? [image.slice(0, at), image.slice(at + 1)] : [image, 'latest'];
    return [name.replace(/^(docker\.io|ghcr\.io|lscr\.io|quay\.io)\//, ''), tag];
  };
  const [image, version] = split(main.image);
  const port = main.ports?.find(({ web }) => web) ?? main.ports?.[0];
  const place = machine ?? world.home.platform.machines[0]!;
  return {
    id: plan.id,
    name: plan.name,
    logo: plan.id,
    about: 'Installed in the demo',
    category: 'Tools',
    version,
    image,
    cpu: 0.008,
    memory: Math.round((main.memory ?? 200 * 2 ** 20) / 2 ** 20),
    port: port?.outside ?? port?.inside ?? 8080,
    answer: 40,
    reach: 'private',
    protection: 'password',
    machines: [place],
    ...(world.isCluster ? { space: plan.id } : {}),
    ...(others.length > 0
      ? {
          parts: [
            { id: main.name, share: 0.7 },
            ...others.map((one) => ({
              id: one.name,
              image: split(one.image)[0],
              version: split(one.image)[1],
              share: 0.3 / others.length,
            })),
          ],
        }
      : {}),
    variables: Object.fromEntries(
      (main.variables ?? []).filter(({ secret }) => !secret).map(({ name, value = '' }) => [name, value]),
    ),
    secrets: (main.variables ?? []).filter(({ secret }) => secret).map(({ name }) => name),
    volumes: (main.volumes ?? []).map(({ name, path }) => ({ id: `${plan.id}-${name}`, name, path })),
  };
}

export function planApp(
  world: World,
  plan: AppPlan,
  machine: string | undefined,
): { files: Change[]; warnings: string[] } {
  const spec = specFrom(world, plan, machine);
  const warnings = [
    ...(world.apps.some(({ id }) => id === plan.id) ? [`${plan.name} is already installed`] : []),
    ...world.apps
      .filter((app) => !world.isCluster && app.port === spec.port)
      .map((app) => `Port ${spec.port} is used by ${app.name}`),
  ];
  const place = world.isCluster ? { repo: world.home.repo, branch: 'main' } : {};
  return { files: [{ path: fileOf(world, spec), before: '', after: textOf(world, spec), ...place }], warnings };
}

export async function installApp(
  lab: DemoLab,
  world: World,
  plan: AppPlan,
  machine: string | undefined,
): Promise<void> {
  if (world.apps.some(({ id }) => id === plan.id)) throw new Error(`${plan.name} is already installed`);
  const spec = specFrom(world, plan, machine);
  const { name, version = '' } = spec;
  const story: Story = { type: 'app', name, image: imageOf(spec.image), from: '', to: version };
  const said = sayingOf(story);
  await steps(lab, [
    ['Downloading the image…', 3, said.download],
    [`Starting ${plan.name}…`, 2, said.start.slice(2)],
  ]);
  await world.store.remove(lab, `gone:app:${plan.id}`);
  await world.store.set(lab, `added:${plan.id}`, JSON.parse(JSON.stringify(spec)) as Json);
  await world.store.set(lab, `change:${plan.id}-${Date.now()}`, {
    name: `Install ${plan.name}`,
    app: plan.id,
    type: 'install',
    after: spec.version,
  });
  lab.refresh('live');
}
export async function removeApp(lab: DemoLab, world: World, id: string): Promise<void> {
  const { name } = world.app(id);
  await steps(lab, [
    [`Removing ${name}…`, 2, [`Container ${id} Stopped`, `Container ${id} Removed`, `Network ${id}_default Removed`]],
  ]);
  await world.store.remove(lab, `added:${id}`);
  await world.store.set(lab, `gone:app:${id}`, true);
  await world.store.set(lab, `change:${id}-${Date.now()}`, { name: `Remove ${name}`, app: id, type: 'remove' });
  lab.refresh('live');
}
