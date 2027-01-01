import { readFile, writeFile } from 'node:fs/promises';
import type { Browser, Page } from '@playwright/test';

export interface Picture {
  quality: number;
  radius: number;
}

export const openSaver = async (browser: Browser) => {
  const tab: Page = await browser.newPage();
  return async (from: string, to: string, { quality, radius }: Picture) => {
    const source = `data:image/png;base64,${await readFile(from, 'base64')}`;
    const encoded = await tab.evaluate(
      async ([address, strength, round]) => {
        const image = new Image();
        image.src = address;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d')!;
        context.beginPath();
        context.roundRect(0, 0, image.width, image.height, round);
        context.clip();
        context.drawImage(image, 0, 0);
        const encode = (at: number) => canvas.toDataURL('image/webp', at).split(',')[1]!;
        const [exact, close] = [encode(1), encode(strength)];
        return exact.length <= close.length ? exact : close;
      },
      [source, quality, radius] as const,
    );
    const data = Buffer.from(encoded, 'base64');
    await writeFile(to, data);
    return data.length;
  };
};
