import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { hubHint } from '../mirror.ts';
import { labDir } from '../paths.ts';
import { inParallel } from '../wait.ts';
import { engine, tryEngine } from './host.ts';

type Images = { olderThanTheirTag: Record<string, string>; otherRegistry: Record<string, string>; unused: string[] };

const images: Images = JSON.parse(await readFile(join(labDir, 'docker', 'images.json'), 'utf8'));

const hasImage = async (image: string) => (await tryEngine(['image', 'inspect', image])).code === 0;

async function pullAs(source: string, image: string): Promise<boolean> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    if ((await tryEngine(['pull', '-q', source], { seconds: 900 })).code === 0) {
      if (source !== image) {
        await engine(['tag', source, image]);
        await engine(['rmi', source]);
      }
      return true;
    }
    await pause(attempt * 2000);
  }
  return false;
}

function sourcesOf(image: string): string[] {
  const older = images.olderThanTheirTag[image];
  if (older) return [older];
  const other =
    images.otherRegistry[image] ?? (image.includes('/') ? undefined : `public.ecr.aws/docker/library/${image}`);
  return other ? [other, image] : [image];
}

async function pull(image: string): Promise<void> {
  if (await hasImage(image)) return;
  for (const source of sourcesOf(image)) {
    if (await pullAs(source, image)) {
      console.log(`pulled ${image}`);
      return;
    }
  }
  throw new Error(`Cannot pull ${image}. ${hubHint}`);
}

export async function pullImages(stacks: string[]): Promise<void> {
  const wanted = new Set(images.unused);
  for (const stack of stacks) {
    const compose = await readFile(join(labDir, 'docker', 'stacks', stack, 'compose.yaml'), 'utf8');
    for (const [, image] of compose.matchAll(/^\s+image: (\S+)$/gm)) wanted.add(image);
  }
  for (const tag of Object.keys(images.olderThanTheirTag)) wanted.add(tag);
  await inParallel([...wanted], 6, pull);
}
