import { findTarget, type Held, type Target } from '../act/find.ts';
import { riders, startOrder } from '../act/order.ts';
import { stopUnit } from '../act/power.ts';
import { keyOf, type Unit } from '../apps/unit.ts';
import { isNameless } from '../collect/disk.ts';
import { isData } from '../collect/volume-ids.ts';
import type { AnyLab } from '../engine/types.ts';
import { withFolders } from '../host/files.ts';
import { removeContainer } from '../host/helper.ts';
import { looksAfter } from '../host/site.ts';
import { complaint, runCompose } from '../setup/compose.ts';
import { writeFiles } from '../setup/deploy.ts';
import { Edits } from '../setup/edits.ts';
import { type Composed, findComposed, isComposed } from '../setup/read.ts';
import { definedIn } from '../setup/service.ts';
import { deleteFolder } from './install.ts';

interface Data {
  volumes: string[];
  folders: string[];
  kept: string[];
}

export function dataOf(
  { units, name, view }: Pick<Target, 'units' | 'name' | 'view'>,
  folder: string | undefined,
): Data {
  const others = view.units.filter((unit) => !units.includes(unit)).flatMap(({ details }) => details?.Mounts ?? []);
  const shared = (path: string) =>
    others.some(({ Source }) => Source === path || Source.startsWith(`${path}/`) || path.startsWith(`${Source}/`));
  const names = new Set([name.toLowerCase(), ...units.flatMap((unit) => [unit.name, keyOf(unit)])]);
  const data: Data = { volumes: [], folders: [], kept: [] };
  for (const { Type, Name, Source } of units.flatMap(({ details }) => details?.Mounts ?? [])) {
    if (Type === 'volume' && Name) (others.some((mount) => mount.Name === Name) ? data.kept : data.volumes).push(Name);
    else if (Type === 'bind' && isData(Source)) {
      const own =
        (folder && Source.startsWith(`${folder}/`)) ||
        Source.split('/')
          .slice(2)
          .some((part) => names.has(part.toLowerCase()));
      (own && !shared(Source) ? data.folders : data.kept).push(Source);
    }
  }
  return { volumes: [...new Set(data.volumes)], folders: [...new Set(data.folders)], kept: [...new Set(data.kept)] };
}

async function removeUnits(lab: AnyLab, units: Unit[]): Promise<void> {
  for (const unit of startOrder(units).reverse()) {
    lab.step(`Removing ${unit.name}`);
    if (unit.seen.State !== 'exited' && unit.seen.State !== 'created') await stopUnit(lab, unit);
    await removeContainer(lab, unit.seen.Id, false);
    lab.print(`Container ${unit.name} Removed`);
  }
}

async function removeServices(lab: AnyLab, { project }: Composed, units: Unit[]): Promise<void> {
  const edits = new Edits(lab, project, keyOf(units[0]!));
  for (const service of new Set(units.map(keyOf)))
    for (const source of definedIn(project, service)) edits.drop(source, ['services', service]);
  const files = await edits.finish();
  await writeFiles(
    lab,
    project,
    files,
    ({ before }) => before,
    ({ after }) => after,
  );
}

export async function uninstall(lab: AnyLab, { item, data }: { item: Held; data: boolean }): Promise<void> {
  const target = await findTarget(lab, item);
  const { units, name, view, main } = target;
  if (units.some(looksAfter)) throw new Error('This site runs in this app, so it cannot be removed here');
  const [rider] = riders(units, view.units);
  if (rider) throw new Error(`${rider.name} uses the network of ${name}. Remove ${rider.name} first`);
  const composed = await findComposed(lab, main, view.units);
  const mine = isComposed(composed) ? view.units.filter(({ place }) => place.project === composed.project.name) : [];
  const whole = isComposed(composed) && mine.every((unit) => units.includes(unit));
  const found = dataOf(target, isComposed(composed) ? composed.project.folder : undefined);
  if (whole) {
    lab.step(`Removing ${name}`);
    const ran = await runCompose(lab, view.units, {
      project: composed.project,
      profiles: ['*'],
      args: ['down', '--remove-orphans'],
    });
    if (ran.code !== 0) throw new Error(`${name} could not be removed: ${complaint(ran)}`);
  } else {
    if (isComposed(composed)) await removeServices(lab, composed, units);
    await removeUnits(lab, units);
  }
  const nameless = found.volumes.filter((volume) => isNameless(volume, null));
  for (const volume of data ? found.volumes : nameless) {
    lab.step(`Deleting ${volume}`);
    await lab.delete(`/volumes/${encodeURIComponent(volume)}`, { ok: [404], timeout: '2m' });
    lab.print(`Volume ${volume} Removed`);
  }
  if (data) {
    for (const folder of found.folders) {
      lab.step(`Deleting ${folder}`);
      await deleteFolder(lab, folder);
      lab.print(`Folder ${folder} Removed`);
    }
    if (whole && isComposed(composed)) await clearProject(lab, composed);
    if (found.kept.length > 0) lab.note(`Not deleted, because it may hold more than ${name}: ${found.kept.join(', ')}`);
  } else if (whole && isComposed(composed))
    lab.note(`The Compose file and the data of ${name} are still in ${composed.project.folder}`);
  lab.refresh('containers');
  lab.refresh('volumes');
}

async function clearProject(lab: AnyLab, { project }: Composed): Promise<void> {
  const own = new Set(
    [...project.sources, ...project.envFiles]
      .map(({ path }) => path)
      .filter((path) => path.startsWith(`${project.folder}/`)),
  );
  const others = await withFolders(lab, [{ from: project.bounds[0]!.from, to: project.folder }], async (archive) =>
    archive.list(project.folder, own),
  );
  if (others.length === 0) return deleteFolder(lab, project.bounds[0]!.from);
  lab.note(`The folder ${project.folder} stays, because it holds other files such as ${others[0]}`);
}
