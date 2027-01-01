import { restartApp, steps, wait } from './flow.ts';
import type { AppSpec } from './homes/types.ts';
import { type Said, type Story, sayingOf } from './said.ts';
import { imageOf, type UpdateMark, type WaitingUpdate, waitingUpdates } from './versions.ts';
import { type DemoLab, openWorld, type World } from './world.ts';

const find = (world: World, id: string): WaitingUpdate => {
  const found = waitingUpdates(world).find(({ spec }) => spec.id === id);
  if (!found) throw new Error('This update is not waiting any more');
  return found;
};
const save = (lab: DemoLab, world: World, id: string, mark: UpdateMark) =>
  world.store.set(lab, `update:${id}`, { ...mark });

const storyOf = (world: World, { spec, installed, available }: WaitingUpdate, app: AppSpec | undefined): Story => ({
  type: spec.type ?? 'app',
  name: spec.name ?? app?.name ?? spec.id,
  image: imageOf(app?.image ?? spec.id),
  from: installed,
  to: available,
  megabytes: spec.download,
  machines: (spec.machines ?? []).map((id) => world.machine(id).name),
  packages: spec.packages,
});

const plan = ({ spec }: WaitingUpdate, app: AppSpec | undefined, said: Said): [string, number, string[]?][] => {
  if (spec.type === 'packages')
    return [
      ['Downloading packages…', 3, said.download],
      ['Installing packages…', 4, said.install],
      ['Cleaning up…', 1],
    ];
  if (spec.type === 'platform')
    return [
      ['Checking the cluster…', 1],
      ...(spec.machines ?? []).map((id, i, all): [string, number, string[]] => {
        const size = said.install.length / all.length;
        return [`Updating ${id}…`, 2, said.install.slice(i * size, (i + 1) * size)];
      }),
    ];
  return [
    ['Downloading the image…', 3, said.download],
    ...(spec.type === 'chart' ? ([['Updating the chart…', 2, said.install]] as [string, number, string[]][]) : []),
    [`Stopping ${app?.name ?? spec.id}…`, 1],
  ];
};

export async function install(lab: DemoLab, id: string): Promise<void> {
  const world = await openWorld(lab);
  const waiting = find(world, id);
  const { spec, index, installed, available } = waiting;
  if (spec.state === 'blocked' && spec.after && waitingUpdates(world).some((other) => other.spec.id === spec.after))
    throw new Error(spec.problem ?? 'The update is blocked');
  const app = spec.app === undefined ? undefined : world.app(spec.app);
  const startedAt = Date.now();
  const fails = waiting.mark?.state === 'failed' ? undefined : spec.fails;
  const said = sayingOf({ ...storyOf(world, waiting, app), ...(fails && { fails }) });
  const progress = (done: number) =>
    save(lab, world, id, { index, state: 'installing', startedAt, progress: done * 0.9 });
  await progress(0);
  lab.refresh('updates');
  await steps(lab, plan(waiting, app, said), progress);
  if (fails) {
    lab.print(said.start.join('\n'));
    await save(lab, world, id, { index, state: 'failed', startedAt, problem: fails });
    throw new Error(fails);
  }
  if (app) {
    lab.step(`Starting ${app.name}…`, 80);
    await restartApp(lab, world, app);
    lab.print(said.start.join('\n'));
  }
  for (const machine of spec.type === 'packages' ? (spec.machines ?? []) : []) {
    lab.step(`Rebooting ${world.machine(machine).name}…`, 85);
    lab.print(`Rebooting ${world.machine(machine).name}`);
    await world.store.set(lab, `reboot:${machine}`, 2000);
    lab.refresh('live');
    await wait(lab, 2);
    lab.print(`${world.machine(machine).name} is back after 41 s`);
  }
  lab.step('Checking health…', 95);
  await wait(lab, 1);
  await save(lab, world, id, { index, state: 'installed', startedAt });
  if (app && !spec.part) {
    await world.store.remove(lab, `image:${app.id}`);
    await world.store.set(lab, `change:${id}-${startedAt}`, {
      name: `Update ${app.name} to ${available}`,
      app: app.id,
      type: 'update',
      before: installed,
      after: available,
    });
  }
  lab.note(`${spec.name ?? app?.name ?? id} runs ${available}`);
}

export async function undo(lab: DemoLab, id: string): Promise<void> {
  const world = await openWorld(lab);
  const mark = world.store.get<UpdateMark>(`update:${id}`);
  const spec = world.home.updates.find((one) => one.id === id);
  if (!mark || !spec) throw new Error('This update was not installed here');
  if (spec.undo === false) throw new Error('This update cannot be rolled back');
  await save(lab, world, id, { ...mark.value, state: 'rollingBack' });
  await steps(lab, [['Downloading the previous version…', 2]]);
  if (spec.app) await restartApp(lab, world, world.app(spec.app));
  await save(lab, world, id, { ...mark.value, state: 'rolledBack' });
}
