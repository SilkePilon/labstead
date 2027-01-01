import type { Unit } from '../apps/unit.ts';
import type { AnyLab } from '../engine/types.ts';
import { bindMounts } from '../host/files.ts';
import { askHelper, type HelperPlan, type Ran } from '../host/helper.ts';
import { needImage } from '../host/images.ts';
import { findSocket, socketMount } from '../host/socket.ts';
import { composeImage } from '../product.ts';
import type { Project } from './project.ts';

const base = ({ name, folder, entries, envFiles }: Project) => [
  '--ansi',
  'never',
  '-p',
  name,
  '--project-directory',
  folder,
  ...entries.flatMap((path) => ['-f', path]),
  ...envFiles
    .filter(({ shared, path }) => shared && path !== `${folder}/.env`)
    .flatMap(({ path }) => ['--env-file', path]),
];

export interface ComposeCall {
  project: Project;
  profiles: string[];
  args: string[];
}

export async function runCompose(lab: AnyLab, units: Unit[], { project, profiles, args }: ComposeCall): Promise<Ran> {
  const image = await needImage(lab, composeImage);
  const home = project.values.HOME;
  const mounts = [socketMount(await findSocket(lab, units, image)), ...bindMounts(project.bounds)];
  const plan: HelperPlan = {
    use: 'compose',
    image,
    entrypoint: ['docker', 'compose'],
    cmd: [...base(project), ...profiles.flatMap((name) => ['--profile', name]), ...args],
    env: [
      `PWD=${project.folder}`,
      ...(args.includes('--remove-orphans') ? [] : ['COMPOSE_IGNORE_ORPHANS=true']),
      ...(home ? [`HOME=${home}`] : []),
    ],
    folder: project.folder,
    minutes: 30,
    host: {
      NetworkMode: 'none',
      UsernsMode: 'host',
      Privileged: false,
      SecurityOpt: ['label=disable'],
      Mounts: mounts,
    },
  };
  return askHelper(lab, plan, undefined, (line) => lab.print(line));
}

const noise =
  /^(\s*$|time=|.*level=warning|\s*(Container|Network|Volume|Image) \S+ +(Creat|Start|Stopp|Remov|Recreat|Running|Waiting|Pull|Healthy|Exited))/;

export function complaint({ err, out }: Ran): string {
  const lines = `${err}\n${out}`.split('\n').map((line) => line.trim());
  const useful = lines.filter((line) => line !== '' && !noise.test(line));
  return (useful.slice(-4).join(' ') || lines.filter(Boolean).slice(-2).join(' '))
    .replace(/^Error response from daemon: /, '')
    .slice(0, 500);
}
