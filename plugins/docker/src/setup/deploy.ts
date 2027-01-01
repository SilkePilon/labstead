import type { Change } from '@labstead/sdk';
import { riders } from '../act/order.ts';
import { waitUntilUp } from '../act/wait.ts';
import { keyOf, type Unit } from '../apps/unit.ts';
import { look } from '../collect/look.ts';
import { toBytes } from '../engine/bytes.ts';
import { writeTar } from '../engine/tar.ts';
import type { AnyLab } from '../engine/types.ts';
import { bindMounts } from '../host/files.ts';
import { askHelper } from '../host/helper.ts';
import { needImage } from '../host/images.ts';
import { composeImage } from '../product.ts';
import { complaint, runCompose } from './compose.ts';
import { keepImage, restoreTag } from './keep.ts';
import { loadProject, type Project } from './project.ts';
import { pullAll } from './pull.ts';
import { forgetLoads } from './read.ts';
import { resolveService, serviceNames } from './service.ts';

const script = `cd /tmp && tar -x && exec 2>&1
find before -type f | while read -r file; do
  path="\${file#before}"
  if [ -e "$path" ]; then cmp -s "$file" "$path"; else [ ! -s "$file" ]; fi || { echo "$path"; exit 3; }
done || exit 3
find after -type f | while read -r file; do cat "$file" > "\${file#after}" || exit 4; done || exit 4`;

export async function writeFiles(
  lab: AnyLab,
  project: Pick<Project, 'bounds'>,
  files: Change[],
  expected: (file: Change) => string,
  next: (file: Change) => string,
): Promise<void> {
  if (files.length === 0) return;
  forgetLoads();
  const entries = files.flatMap((file) => [
    { name: `before${file.path}`, data: toBytes(expected(file)) },
    { name: `after${file.path}`, data: toBytes(next(file)) },
  ]);
  const ran = await askHelper(
    lab,
    {
      use: 'write',
      image: await needImage(lab, composeImage),
      entrypoint: ['sh', '-c'],
      cmd: [script],
      minutes: 5,
      host: {
        NetworkMode: 'none',
        UsernsMode: 'host',
        SecurityOpt: ['label=disable'],
        Mounts: bindMounts(project.bounds.map((bound) => ({ ...bound, write: true }))),
      },
    },
    writeTar(entries),
  );
  forgetLoads();
  const said = ran.out.trim();
  if (ran.code === 3) throw new Error(`${said} was changed in the meantime. Open it again and repeat the change`);
  if (ran.code !== 0) throw new Error(`The files could not be written. ${said || ran.err.trim()}`);
  for (const { path } of files) lab.print(`Changed ${path}`);
}

export interface Rollout {
  services: string[];
  whole?: boolean;
  force?: boolean;
  files: Change[];
}

const profilesOf = (project: Project, units: Unit[]) => [
  ...new Set(
    units
      .filter(({ place }) => place.project === project.name)
      .flatMap((unit) => (resolveService(project, keyOf(unit))?.body.profiles ?? []) as string[]),
  ),
];

const isOn = ({ seen }: Unit) => seen.State === 'running' || seen.State === 'restarting';

async function up(
  lab: AnyLab,
  project: Project,
  units: Unit[],
  { services, whole, force }: Rollout,
  start: boolean,
): Promise<void> {
  const ran = await runCompose(lab, units, {
    project,
    profiles: profilesOf(project, units),
    args: [
      'up',
      '-d',
      '--no-build',
      '--pull',
      'never',
      ...(start ? [] : ['--no-start']),
      ...(force ? ['--force-recreate'] : []),
      ...(whole ? ['--remove-orphans'] : ['--no-deps', ...services]),
    ],
  });
  if (ran.code !== 0) throw new Error(complaint(ran) || `Compose ended with code ${ran.code}`);
}

export async function rollOut(lab: AnyLab, unit: Unit, units: Unit[], rollout: Rollout): Promise<void> {
  const project = await loadProject(lab, unit, units);
  const mine = units.filter(({ place }) => place.project === project.name);
  const named = mine.filter((one) => rollout.services.includes(keyOf(one)));
  const along = riders(named, mine);
  const names = new Set(serviceNames(project));
  const services = [...new Set([...rollout.services, ...along.map(keyOf)])].filter((name) => names.has(name));
  const touched = rollout.whole ? mine : mine.filter((one) => services.includes(keyOf(one)));
  const start = touched.length === 0 || touched.some(isOn);
  const old = touched.map((one) => ({ name: one.name, image: one.image, id: one.seen.ImageID }));
  const wanted = (rollout.whole ? serviceNames(project) : services).flatMap((service) => {
    const body = resolveService(project, service)?.body;
    return body?.image && !body.build && body.pull_policy !== 'never'
      ? [{ image: String(body.image), ...(body.platform ? { platform: String(body.platform) } : {}) }]
      : [];
  });
  const fresh = rollout.force ? wanted : wanted.filter(({ image }) => !old.some((one) => one.image === image));
  for (const { name, id } of old) await keepImage(lab, name, id);
  for (const one of along)
    if (!rollout.services.includes(keyOf(one)))
      lab.note(`${one.name} starts again too, because it uses the network of this container`);
  const final = { ...rollout, services };
  try {
    await pullAll(lab, fresh, units);
  } catch (error) {
    await writeFiles(
      lab,
      project,
      rollout.files,
      ({ after }) => after,
      ({ before }) => before,
    );
    throw error;
  }
  lab.step(start ? 'Starting the new version' : 'Applying the change');
  try {
    await up(lab, project, units, final, start);
    if (start) await check(lab, project, final);
  } catch (error) {
    lab.signal.throwIfAborted();
    const why = error instanceof Error ? error.message : String(error);
    lab.step('Going back to the old version');
    await writeFiles(
      lab,
      project,
      rollout.files,
      ({ after }) => after,
      ({ before }) => before,
    );
    for (const { image, id } of old) await restoreTag(lab, image, id).catch(() => {});
    const before = await loadProject(lab, unit, units);
    await up(
      lab,
      before,
      units,
      { ...final, services: services.filter((name) => serviceNames(before).includes(name)), force: true },
      start,
    ).catch((again) => {
      throw new Error(`${why}. Going back failed too: ${again instanceof Error ? again.message : again}`, {
        cause: error,
      });
    });
    throw new Error(`${why}. The old version runs again`, { cause: error });
  }
}

async function check(lab: AnyLab, project: Project, { services, whole }: Rollout): Promise<void> {
  const { units } = await look(lab);
  const started = units.filter(
    (unit) => unit.place.project === project.name && (whole || services.includes(keyOf(unit))),
  );
  for (const unit of started) {
    if (!isOn(unit) && unit.details?.State.ExitCode === 0) continue;
    lab.step(`Waiting for ${unit.name}`);
    await waitUntilUp(lab, unit.seen.Id, unit.name);
  }
}
