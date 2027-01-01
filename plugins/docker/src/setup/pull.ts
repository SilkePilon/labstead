import { isId, readImage } from '../apps/image.ts';
import { compose } from '../apps/labels.ts';
import type { Unit } from '../apps/unit.ts';
import type { AnyLab } from '../engine/types.ts';
import { homeOf } from '../host/files.ts';
import { askHelper } from '../host/helper.ts';
import { hasImage, needImage, pullImage } from '../host/images.ts';
import { findLogin } from '../host/login.ts';
import { findSocket, socketMount } from '../host/socket.ts';
import { composeImage } from '../product.ts';
import { complaint } from './compose.ts';

export interface Wanted {
  image: string;
  platform?: string;
}

async function pullWithLogin(
  lab: AnyLab,
  { image, platform }: Wanted,
  units: Unit[],
): Promise<{ problem?: string } | undefined> {
  const homes = units.flatMap(({ labels }) => homeOf(labels[compose.folder] ?? '') ?? []);
  const login = await findLogin(lab, [...new Set(homes)], readImage(image).registry);
  if (!login) return undefined;
  const helper = await needImage(lab, composeImage);
  const ran = await askHelper(lab, {
    use: 'pull',
    image: helper,
    entrypoint: ['docker', 'pull', '--quiet'],
    cmd: [...(platform ? ['--platform', platform] : []), image],
    env: ['DOCKER_CONFIG=/root/.docker'],
    host: {
      NetworkMode: 'none',
      UsernsMode: 'host',
      SecurityOpt: ['label=disable'],
      Mounts: [socketMount(await findSocket(lab, units, helper)), login],
    },
  });
  return ran.code === 0 ? {} : { problem: complaint(ran) };
}

export async function pullAll(lab: AnyLab, wanted: Wanted[], units: Unit[]): Promise<void> {
  const images = [
    ...new Map(
      wanted.filter(({ image }) => !isId(image)).map((one) => [`${one.image} ${one.platform ?? ''}`, one]),
    ).values(),
  ];
  for (const [index, { image, platform }] of images.entries()) {
    const step = (done: number) => lab.step(`Downloading ${image}`, (index + done) / images.length);
    step(0);
    try {
      await pullImage(lab, image, { ...(platform ? { platform } : {}), onProgress: step });
    } catch (error) {
      lab.signal.throwIfAborted();
      const second = await pullWithLogin(lab, { image, ...(platform ? { platform } : {}) }, units);
      if (second && !second.problem) continue;
      if (!(await hasImage(lab, image)))
        throw second ? new Error(`Download of ${image}: ${second.problem}`, { cause: error }) : error;
      lab.note(`${image} could not be downloaded, so the copy on the machine is used`);
    }
  }
}
