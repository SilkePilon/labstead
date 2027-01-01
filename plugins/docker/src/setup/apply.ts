import type { Change, Setup } from '@labstead/sdk';
import { findTarget, type Held, type Target } from '../act/find.ts';
import type { AnyLab } from '../engine/types.ts';
import { recreateUnit, updateLive } from '../recreate/recreate.ts';
import { type Rollout, rollOut, writeFiles } from './deploy.ts';
import { readDotenv } from './dotenv.ts';
import { checkChange } from './plan.ts';
import type { Project } from './project.ts';
import { type Composed, findComposed, isComposed } from './read.ts';
import { changedServices } from './service.ts';

const withTexts = async (
  lab: AnyLab,
  project: Project,
  files: Change[],
  pick: (file: Change) => string,
): Promise<Project> => {
  const texts = new Map(files.map((file) => [file.path, pick(file)]));
  const sources = await Promise.all(
    project.sources.map(async (source) => {
      const text = texts.get(source.path);
      return text === undefined ? source : { ...source, text, value: await lab.yaml.parse(text) };
    }),
  );
  const envFiles = project.envFiles.map((file) => ({ ...file, text: texts.get(file.path) ?? file.text }));
  const values = { ...project.values };
  for (const { shared, text, path } of envFiles) {
    if (!shared || !texts.has(path)) continue;
    for (const { name, value } of readDotenv(text)) values[name] = value;
  }
  return { ...project, sources, envFiles, values };
};

async function planRollout(
  lab: AnyLab,
  { project, service }: Composed,
  change: Partial<Setup>,
  files: Change[],
): Promise<Rollout> {
  const [before, after] = await Promise.all([
    withTexts(lab, project, files, (file) => file.before),
    withTexts(lab, project, files, (file) => file.after),
  ]);
  const changed = changedServices(before, after);
  if (Object.keys(change).length === 0) return { services: changed, whole: true, files };
  const services = [...new Set([service, ...changed])];
  return { services, files, ...(change.image === undefined ? {} : { force: true }) };
}

async function applyPlain(lab: AnyLab, target: Target, change: Partial<Setup>): Promise<void> {
  if (target.main.place.origin === 'service')
    throw new Error(`${target.main.name} is managed by another service of the machine, so it cannot be changed here`);
  if (
    Object.keys(change).every((key) => ['memory', 'reserved', 'cpu', 'restart'].includes(key)) &&
    (await updateLive(lab, target.main, change))
  )
    return;
  await recreateUnit(lab, target.main, target.view.units, change);
}

export async function applySetup(
  lab: AnyLab,
  { item, change, files }: { item: Held; change: Partial<Setup>; files: Change[] },
): Promise<void> {
  checkChange(change);
  const target = await findTarget(lab, item);
  const composed = await findComposed(lab, target.main, target.view.units);
  if (!isComposed(composed)) {
    if (files.length > 0) throw new Error(composed.reason);
    return applyPlain(lab, target, change);
  }
  const rollout = await planRollout(lab, composed, change, files);
  lab.step('Writing the files');
  await writeFiles(
    lab,
    composed.project,
    files,
    ({ before }) => before,
    ({ after }) => after,
  );
  await rollOut(lab, target.main, target.view.units, rollout);
  lab.refresh('containers');
}

export async function finishSetup(lab: AnyLab, { item, files }: { item: Held; files: Change[] }): Promise<void> {
  const target = await findTarget(lab, item);
  const composed = await findComposed(lab, target.main, target.view.units);
  if (!isComposed(composed)) throw new Error(composed.reason);
  const { services } = await planRollout(lab, composed, { image: '' }, files);
  await rollOut(lab, target.main, target.view.units, { services, files: [], force: true });
  lab.refresh('containers');
}
