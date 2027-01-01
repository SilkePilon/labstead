import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { PRODUCT } from '../apps/web/src/name.ts';
import { inRoot } from './lib/paths.ts';
import { line, size as sizeText } from './lib/print.ts';
import { ground, markPng, markSvg } from './readme/mark.ts';
import { ico } from './readme/png.ts';

const color = `#${ground.map((value) => value.toString(16).padStart(2, '0')).join('')}`;
const { description } = JSON.parse(await readFile(inRoot('package.json'), 'utf8')) as { description: string };

const manifest = {
  id: './',
  name: PRODUCT,
  short_name: PRODUCT,
  description,
  start_url: './',
  scope: './',
  display: 'standalone',
  background_color: color,
  theme_color: color,
  icons: [
    { src: 'icon.svg', type: 'image/svg+xml', sizes: 'any' },
    { src: 'icon-192.png', type: 'image/png', sizes: '192x192' },
    { src: 'icon-512.png', type: 'image/png', sizes: '512x512' },
    { src: 'icon-maskable.png', type: 'image/png', sizes: '512x512', purpose: 'maskable' },
  ],
};

const small = { cells: 16 };
const large = { cells: 32 };
const site = {
  'favicon.ico': ico([16, 32, 48].map((size) => ({ size, data: markPng(size, small) }))),
  'icon.svg': markSvg(small),
  'icon-192.png': markPng(192, large),
  'icon-512.png': markPng(512, large),
  'icon-maskable.png': markPng(512, { ...large, core: 0.1, reach: 0.4 }, 'square'),
  'icon-apple.png': markPng(180, { cells: 36 }, 'square'),
  'badge.png': markPng(96, small, 'none'),
  'manifest.webmanifest': `${JSON.stringify(manifest, null, 2)}\n`,
};

const save = async (path: string, data: string | Buffer) => {
  await writeFile(inRoot(path), data);
  line(`${path}  ${sizeText(data.length)}`);
};
await mkdir(inRoot('.github/media'), { recursive: true });
await save('.github/media/mark.svg', markSvg(large));
for (const [name, data] of Object.entries(site)) await save(`apps/web/public/${name}`, data);
