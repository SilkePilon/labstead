export interface Facts {
  machineId?: string;
  uuid?: string;
  model?: string;
  chip?: string;
  type: 'physical' | 'virtual' | 'container';
  shape?: 'laptop' | 'board' | 'nas' | 'mini' | 'desktop' | 'server';
  ips: string[];
  macs: string[];
  cards: string[];
  plugged: { name: string; path?: string; id?: string }[];
}
const split = (lines: string[]) =>
  lines.map((line) => {
    const space = line.indexOf(' ');
    return space < 0 ? [line, ''] : [line.slice(0, space), line.slice(space + 1).trim()];
  }) as [string, string][];

const virtual =
  /kvm|qemu|vmware|virtualbox|virtual machine|bochs|openstack|droplet|hvm|compute engine|bhyve|parallels/i;
const noName = /^(to be filled|system product|default string|not (specified|applicable)|none|o\.e\.m|unknown)/i;
const laptops = new Set(['8', '9', '10', '14', '31', '32']);
const servers = new Set(['17', '23', '25', '28', '29']);

function shapeOf(pick: (key: string) => string | undefined): Facts['shape'] {
  if (pick('nas')) return 'nas';
  if (pick('board')) return 'board';
  const chassis = pick('chassis') ?? '';
  if (laptops.has(chassis)) return 'laptop';
  if (servers.has(chassis)) return 'server';
  if (chassis === '35') return 'mini';
  return ['3', '4', '5', '6', '7'].includes(chassis) ? 'desktop' : undefined;
}

const clean = (text: string | undefined) => (text && !noName.test(text) ? text : undefined);

export function readFacts(lines: string[]): Facts {
  const pairs = split(lines);
  const pick = (key: string) => pairs.find(([name, value]) => name === key && value !== '')?.[1];
  const all = (key: string) => pairs.filter(([name]) => name === key).map(([, value]) => value.split(/\s+/));
  const inContainer = pick('container') !== undefined;
  const product = `${pick('vendor') ?? ''} ${pick('product') ?? ''}`;
  const type = inContainer ? 'container' : virtual.test(product) ? 'virtual' : 'physical';
  const route = pick('route') ?? '';
  const main = /\bdev (\S+)/.exec(route)?.[1];
  const source = /\bsrc (\S+)/.exec(route)?.[1];
  const cards = all('card').filter(([name, real]) => real === 'yes' || name === main);
  const names = cards.map(([name]) => name!);
  const ips = all('ip')
    .filter(([name]) => names.includes(name!))
    .map(([, ip]) => ip!.split('/')[0]!)
    .filter((ip) => !ip.startsWith('fe80'));
  const vendor = clean(pick('vendor'));
  const model = clean(pick('product'));
  const named =
    pick('board') ?? (model && vendor && !model.startsWith(vendor.split(' ')[0]!) ? `${vendor} ${model}` : model);
  const serials = all('serial').map(([path]) => path!);
  const usb = pairs
    .filter(([name]) => name === 'usb')
    .map(([, value]) => {
      const [id = '', ...rest] = value.split(/\s+/);
      return { id, name: rest.filter((word, index) => word !== rest[index - 1]).join(' ') };
    })
    .filter(({ name }) => name !== '');
  const wordsIn = (text: string) =>
    text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length > 2);
  const shape = type === 'physical' ? shapeOf(pick) : undefined;
  return {
    type,
    ...(shape ? { shape } : {}),
    ...(pick('machine-id') ? { machineId: pick('machine-id') } : {}),
    ...(pick('uuid') && !inContainer ? { uuid: pick('uuid')!.toLowerCase() } : {}),
    ...(named && type === 'physical' ? { model: named } : {}),
    ...(pick('chip') ? { chip: pick('chip') } : {}),
    ips: [...new Set([...(source ? [source] : []), ...ips])],
    macs: cards
      .map(([, , mac]) => mac)
      .filter((mac): mac is string => mac !== undefined && mac !== '00:00:00:00:00:00'),
    cards: names,
    plugged: usb.map(({ id, name }) => {
      const path = serials.find((serial) => wordsIn(name).some((word) => serial.toLowerCase().includes(word)));
      return { name, id, ...(path ? { path } : {}) };
    }),
  };
}
