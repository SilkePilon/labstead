import type { AppPlan, Change } from '@labstead/sdk';
import { waitUntilUp } from '../act/wait.ts';
import { look } from '../collect/look.ts';
import { toBytes } from '../engine/bytes.ts';
import { type Entry, writeTar } from '../engine/tar.ts';
import type { AnyLab } from '../engine/types.ts';
import { lastOf, parentOf, withFolders } from '../host/files.ts';
import { askHelper } from '../host/helper.ts';
import { imageWithShell } from '../host/images.ts';
import { complaint, runCompose } from '../setup/compose.ts';
import { readDotenv } from '../setup/dotenv.ts';
import type { Project } from '../setup/project.ts';
import { pullAll } from '../setup/pull.ts';
import { resolveService, serviceNames } from '../setup/service.ts';
import { makeFolders, ownedFolders } from './folders.ts';

const topOf = (path: string) => `/${path.split('/')[1]}`;

export async function deleteFolder(lab: AnyLab, folder: string): Promise<void> {
  if (folder.split('/').filter(Boolean).length < 2) throw new Error(`${folder} is too important to delete`);
  const { code, err } = await askHelper(lab, {
    use: 'delete',
    image: await imageWithShell(lab),
    entrypoint: ['rm', '-rf'],
    cmd: [`/parent/${lastOf(folder)}`],
    minutes: 30,
    host: {
      NetworkMode: 'none',
      UsernsMode: 'host',
      SecurityOpt: ['label=disable'],
      Mounts: [{ Type: 'bind', Source: parentOf(folder), Target: '/parent' }],
    },
  });
  if (code !== 0) throw new Error(`${folder} could not be deleted: ${err.trim()}`);
}

async function writeNew(lab: AnyLab, folder: string, files: Change[], owner: Partial<Entry>): Promise<void> {
  const top = topOf(folder);
  await withFolders(lab, [{ from: top, write: true }], async (archive) => {
    if (await archive.stat(folder)) throw new Error(`The folder ${folder} exists already`);
    const missing: string[] = [];
    for (let path = folder; path !== top; path = parentOf(path)) if (!(await archive.stat(path))) missing.unshift(path);
    const entries = [
      ...missing.map((path) => ({ name: path.slice(top.length + 1), type: 'folder' as const, mode: 0o755, ...owner })),
      ...files.map(({ path, after }) => ({
        name: path.slice(top.length + 1),
        data: toBytes(after),
        mode: path.endsWith('.env') ? 0o600 : 0o644,
        ...owner,
      })),
    ];
    await archive.put(top, writeTar(entries), folder);
  });
}

const ownerLike = async (lab: AnyLab, folder: string): Promise<Partial<Entry>> => {
  const { units } = await look(lab);
  const file = units
    .map(({ labels }) => labels['com.docker.compose.project.config_files']?.split(',')[0])
    .find((path) => path?.startsWith(`${parentOf(folder)}/`));
  if (!file) return {};
  const found = await withFolders(lab, [{ from: parentOf(file) }], (archive) => archive.entry(file)).catch(
    () => undefined,
  );
  return found ? { uid: found.entry.uid, gid: found.entry.gid } : {};
};

async function makeProject(lab: AnyLab, folder: string, files: Change[]): Promise<Project> {
  const main = files.find(({ path }) => /\.ya?ml$/.test(path));
  if (!main) throw new Error('There is no Compose file to install');
  const env = files.find(({ path }) => path.endsWith('/.env'));
  return {
    name: lastOf(folder),
    folder,
    entries: [main.path],
    sources: [{ path: main.path, text: main.after, value: await lab.yaml.parse(main.after), base: folder }],
    envFiles: env ? [{ path: env.path, text: env.after, shared: true }] : [],
    bounds: [{ from: folder }],
    values: Object.fromEntries(readDotenv(env?.after ?? '').map(({ name, value }) => [name, value])),
  };
}

export async function install(lab: AnyLab, { app, files }: { app: AppPlan; files: Change[] }): Promise<void> {
  const folder = parentOf(files[0]!.path);
  const project = await makeProject(lab, folder, files);
  const { units } = await look(lab);
  await pullAll(
    lab,
    serviceNames(project).flatMap((service) => {
      const image = resolveService(project, service)?.body.image;
      return image ? [{ image: String(image) }] : [];
    }),
    units,
  );
  lab.step('Writing the files');
  await writeNew(lab, folder, files, await ownerLike(lab, folder));
  try {
    await makeFolders(lab, await ownedFolders(lab, app, files));
    lab.step(`Starting ${app.name}`);
    const ran = await runCompose(lab, units, { project, profiles: [], args: ['up', '-d', '--pull', 'never'] });
    if (ran.code !== 0) throw new Error(complaint(ran));
    const started = (await look(lab)).units.filter(({ place }) => place.project === project.name);
    for (const unit of started) await waitUntilUp(lab, unit.seen.Id, unit.name, { seconds: 180 });
  } catch (error) {
    lab.signal.throwIfAborted();
    lab.step('Cleaning up');
    await runCompose(lab, units, { project, profiles: [], args: ['down', '--volumes', '--timeout', '5'] }).catch(
      () => undefined,
    );
    await deleteFolder(lab, folder).catch(() => lab.note(`The folder ${folder} is left over`));
    throw new Error(`${app.name} was not installed. ${error instanceof Error ? error.message : error}`, {
      cause: error,
    });
  }
  lab.refresh('containers');
  lab.refresh('volumes');
}
