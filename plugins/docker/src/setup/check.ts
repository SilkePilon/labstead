import type { Change } from '@labstead/sdk';
import { findTarget, type Held } from '../act/find.ts';
import { toBytes } from '../engine/bytes.ts';
import { writeTar } from '../engine/tar.ts';
import type { AnyLab } from '../engine/types.ts';
import { runOnBench } from '../host/bench.ts';
import { bindMounts } from '../host/files.ts';
import { askHelper } from '../host/helper.ts';
import { needImage } from '../host/images.ts';
import { composeImage } from '../product.ts';
import { readComplaint } from './complaints.ts';
import { isComposed, shareComposed } from './read.ts';

export interface Fault {
  path: string;
  line?: number;
  text: string;
}

const script = `folder="$1"; shift; mkdir -p "$folder" && tar -x -C "$folder" && docker compose "$@"; code=$?; rm -rf "$folder"; exit $code`;
export async function checkFiles(lab: AnyLab, { item, files }: { item: Held; files: Change[] }): Promise<Fault[]> {
  const faults: Fault[] = [];
  for (const { path, after } of files) {
    if (!/\.ya?ml$/.test(path)) continue;
    await lab.yaml.parse(after).catch((error: unknown) => {
      const text = error instanceof Error ? error.message : String(error);
      faults.push({ path, ...readComplaint(text.replace(/^The YAML has a mistake: /, ''), after) });
    });
  }
  if (faults.length > 0) return faults;
  const { main, view } = await findTarget(lab, item);
  const composed = await shareComposed(lab, main, view.units);
  if (!isComposed(composed)) throw new Error(composed.reason);
  const { project } = composed;
  const changed = new Map(files.map(({ path, after }) => [path, after]));
  const folder = `/check-${crypto.randomUUID().slice(0, 8)}`;
  const place = (path: string) => (changed.has(path) ? `${folder}${path}` : path);
  const shared = project.envFiles.filter((file) => file.shared).map(({ path }) => path);
  const tar = writeTar([...changed].map(([path, text]) => ({ name: path.slice(1), data: toBytes(text) })));
  const command = ['sh', '-c', script, 'check', folder];
  const words = [
    '-p',
    project.name,
    '--project-directory',
    project.folder,
    ...project.entries.flatMap((path) => ['-f', place(path)]),
    ...shared.flatMap((path) => ['--env-file', place(path)]),
    'config',
    '--quiet',
  ];
  const ran =
    (await runOnBench(lab, project.bounds, [...command, ...words], tar)) ??
    (await askHelper(
      lab,
      {
        use: 'check',
        image: await needImage(lab, composeImage),
        entrypoint: command,
        cmd: words,
        minutes: 5,
        host: { NetworkMode: 'none', UsernsMode: 'host', Mounts: bindMounts(project.bounds) },
      },
      tar,
    ));
  if (ran.code === 0) return [];
  const lines = ran.err.split('\n').filter((line) => line.trim() && !/level=warning/.test(line));
  const text = lines.join(' ').replaceAll(`${folder}/`, '/').slice(0, 600) || 'Compose does not accept the file';
  const path =
    files.find((file) => text.includes(file.path))?.path ??
    files.find((file) => /\.ya?ml$/.test(file.path))?.path ??
    files[0]?.path ??
    project.entries[0]!;
  return [{ path, ...readComplaint(text, changed.get(path) ?? '') }];
}
