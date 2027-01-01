import { readImage } from '../apps/image.ts';
import type { Unit } from '../apps/unit.ts';
import { product, siteImage } from '../product.ts';

export const looksAfter = ({ image, labels }: Pick<Unit, 'image' | 'labels'>) =>
  siteImage.test(readImage(image).repo) || labels['org.opencontainers.image.title'] === product;
