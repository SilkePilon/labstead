import { type ImageRef, parseRef } from '../registry/ref.ts';

export interface ChartRef {
  address: string;
  name: string;
  image?: ImageRef;
}

export const parseChart = (name: string, source: string): ChartRef | undefined => {
  const address = source
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/index\.yaml$/, '');
  if (/^https?:\/\//.test(address)) return { address, name };
  const bare = address.replace(/^oci:\/\//, '');
  const full = bare.endsWith(`/${name}`) ? bare : `${bare}/${name}`;
  const image = parseRef(full);
  return image && { address: `oci://${full}`, name, image };
};
