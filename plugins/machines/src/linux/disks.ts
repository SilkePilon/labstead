import { type Disk, type Plugged, some } from '../facts.ts';

interface Found {
  name: string;
  place: string;
  words: Map<string, string>;
}

const emulated = /QEMU|VBOX|VMware|Virtual|virtio/i;
const lifeOf = (text: string | undefined) => {
  const steps = (text ?? '')
    .split(' ')
    .map((part) => Number.parseInt(part, 16))
    .filter((step) => step > 0 && step <= 11);
  return steps.length > 0 ? Math.max(0, 100 - (Math.max(...steps) - 1) * 10) : undefined;
};
const endOf = (text: string | undefined) => Number.parseInt(text ?? '', 16) >= 2;

export function readDisks(lines: string[]): Disk[] {
  const found: Found[] = [];
  const listed = new Map<string, Record<string, string>>();
  for (const line of lines) {
    const [, name, place] = /^disk (\S+) (.*)$/.exec(line) ?? [];
    if (name) found.push({ name, place: place!, words: new Map() });
    else if (line.startsWith('NAME="')) {
      const row = Object.fromEntries(
        [...line.matchAll(/(\w+)="([^"]*)"/g)].map(([, key, value]) => [key, value!.trim()]),
      );
      listed.set(row.NAME ?? '', row);
    } else {
      const at = line.indexOf(' ');
      if (at > 0) found.at(-1)?.words.set(line.slice(0, at), line.slice(at + 1).trim());
    }
  }
  return found.flatMap(({ name, place, words }) => {
    const row = listed.get(name) ?? {};
    const model = words.get('model') ?? (row.MODEL || words.get('name'));
    if (/^(vd|xvd)/.test(name) || emulated.test(`${model} ${place.includes('/virtio') ? 'virtio' : ''}`)) return [];
    const card = name.startsWith('mmcblk');
    const size = Number(words.get('size')) * 512;
    if (!size) return [];
    return some<Disk>({
      name,
      path: `/dev/${name}`,
      size,
      type: card
        ? 'card'
        : /\/usb\d/.test(place) || row.TRAN === 'usb'
          ? 'usb'
          : words.get('rotational') === '1'
            ? 'hdd'
            : 'ssd',
      model,
      serial: row.SERIAL || words.get('serial'),
      lifeLeft: lifeOf(words.get('life_time')),
      worn: words.has('pre_eol_info') ? endOf(words.get('pre_eol_info')) : undefined,
    });
  });
}

export function readPlugged(lines: string[]): Plugged[] {
  const devices = new Map<string, { words: Map<string, string>; paths: string[] }>();
  const loose: Plugged[] = [];
  let words = new Map<string, string>();
  for (const line of lines) {
    const at = line.indexOf(' ');
    const key = line.slice(0, at);
    const value = line.slice(at + 1).trim();
    if (key === 'usb') {
      words = new Map();
      devices.set(value, { words, paths: [] });
    } else if (key === 'serial' && value.startsWith('/dev/')) {
      const [path = '', place = ''] = value.split(' ');
      const owner = [...place.matchAll(/\/(\d+-[\d.]+)(?=\/)/g)].map(([, id]) => id!).findLast((id) => devices.has(id));
      if (owner) devices.get(owner)!.paths.push(path);
      else loose.push({ name: path.split('/').at(-1)!, path });
    } else if (key === 'port') loose.push({ name: value, path: value });
    else words.set(key, value);
  }
  return [
    ...[...devices].flatMap(([, { words: own, paths }]) => {
      const id = own.has('idVendor') ? `${own.get('idVendor')}:${own.get('idProduct')}` : undefined;
      const maker = own.get('manufacturer') ?? '';
      const product = own.get('product') ?? '';
      const name = product.startsWith(maker) ? product : `${maker} ${product}`.trim();
      const base = { name: name || `USB device ${id}`, id };
      return paths.length > 0 ? paths.map((path) => some({ ...base, path })) : [some(base)];
    }),
    ...loose,
  ];
}
