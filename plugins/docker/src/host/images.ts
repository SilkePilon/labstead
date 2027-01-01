import { readImage } from '../apps/image.ts';
import { explain, isMissing } from '../engine/errors.ts';
import type { AnyLab, ImageSummary } from '../engine/types.ts';
import { shellImage } from '../product.ts';
import { looksAfter } from './site.ts';

interface Progress {
  status?: string;
  id?: string;
  error?: string;
  errorDetail?: { message?: string };
  progressDetail?: { current?: number; total?: number };
}

const isStep = ({ status = '' }: Progress) =>
  /^(Downloading|Extracting|Pull complete|Download complete|Already exists)$/.test(status);

export class Layers {
  readonly #done = new Map<string, number>();

  add(progress: Progress): number | undefined {
    const { id, status = '', progressDetail: { current = 0, total = 0 } = {} } = progress;
    if (!id || (!isStep(progress) && status !== 'Pulling fs layer')) return undefined;
    const part = total > 0 ? current / total : 0;
    const value = /complete|exists/i.test(status)
      ? status.startsWith('Download')
        ? 0.8
        : 1
      : status === 'Extracting'
        ? 0.8 + part * 0.2
        : part * 0.8;
    this.#done.set(id, Math.max(value, this.#done.get(id) ?? 0));
    const all = [...this.#done.values()];
    return all.reduce((sum, one) => sum + one, 0) / all.length;
  }
}

const counting = /^(Pulling fs layer|Waiting|Downloading|Verifying Checksum|Download complete|Extracting)$/;
const sizeText = (bytes: number) => (bytes < 1e6 ? `${Math.ceil(bytes / 1000)} kB` : `${(bytes / 1e6).toFixed(1)} MB`);

export class PullLines {
  readonly #sizes = new Map<string, number>();
  readonly #loaded = new Set<string>();

  read({ id, status = '', progressDetail: { total = 0 } = {} }: Progress): string | undefined {
    if (id && status === 'Downloading' && total > 0) this.#sizes.set(id, total);
    if (id && status === 'Download complete') this.#loaded.add(id);
    if (!status || counting.test(status)) return undefined;
    if (!id) return status;
    this.#loaded.delete(id);
    return this.#line(id, status);
  }
  rest(): string[] {
    return [...this.#loaded].map((id) => this.#line(id, 'Download complete'));
  }
  #line(id: string, status: string): string {
    const size = this.#sizes.get(id);
    return `${id}: ${status}${size ? ` (${sizeText(size)})` : ''}`;
  }
}

export interface PullOptions {
  platform?: string;
  onProgress?(done: number): void;
}

const PAUSES = ['5s', '20s', '60s'] as const;
const asksForPause = (error: unknown) => error instanceof Error && /retry-after: [\d.]+(µs|us|ms)/.test(error.message);

export async function pullImage(lab: AnyLab, name: string, options: PullOptions = {}): Promise<void> {
  for (const pause of PAUSES) {
    try {
      return await pullOnce(lab, name, options);
    } catch (error) {
      if (!asksForPause(error)) throw error;
      await lab.sleep(pause);
    }
  }
  await pullOnce(lab, name, options);
}

async function pullOnce(lab: AnyLab, name: string, { platform, onProgress }: PullOptions): Promise<void> {
  const { tag, digest } = readImage(name);
  const fromImage = tag || digest ? name : `${name}:latest`;
  const answer = await lab.fetch('/images/create', { method: 'POST', query: { fromImage, platform }, timeout: '30m' });
  if (!answer.ok) {
    const text = await answer.text();
    throw explain(new Error(readMessage(text)), `Download of ${name}`);
  }
  const layers = new Layers();
  const told = new PullLines();
  let last = 0;
  for await (const line of answer.lines()) {
    if (!line.trim()) continue;
    const progress = JSON.parse(line) as Progress;
    const error = progress.errorDetail?.message ?? progress.error;
    if (error) throw explain(new Error(error), `Download of ${name}`);
    const text = told.read(progress);
    if (text) lab.print(text);
    const done = layers.add(progress);
    if (done === undefined || Date.now() - last < 500) continue;
    last = Date.now();
    onProgress?.(done);
  }
  for (const text of told.rest()) lab.print(text);
}

const readMessage = (text: string) => {
  try {
    return (JSON.parse(text) as { message?: string }).message ?? text;
  } catch {
    return text;
  }
};

export async function hasImage(lab: AnyLab, name: string): Promise<boolean> {
  try {
    await lab.get(`/images/${name}/json`);
    return true;
  } catch (error) {
    if (isMissing(error)) return false;
    throw error;
  }
}

export async function needImage(lab: AnyLab, name: string): Promise<string> {
  if (!(await hasImage(lab, name))) await pullImage(lab, name);
  return name;
}

const siteImageOf = (images: ImageSummary[]) =>
  images.find(({ RepoTags, Labels }) => looksAfter({ image: RepoTags?.[0] ?? '', labels: Labels ?? {} }));

export async function anyImage(lab: AnyLab): Promise<string> {
  const images = await lab.get<ImageSummary[]>('/images/json');
  const found = siteImageOf(images) ?? [...images].sort((a, b) => a.Size - b.Size).find(({ Size }) => Size > 0);
  return found ? found.Id : needImage(lab, shellImage);
}

export async function imageWithShell(lab: AnyLab): Promise<string> {
  const images = await lab.get<ImageSummary[]>('/images/json');
  return siteImageOf(images)?.Id ?? needImage(lab, shellImage);
}
