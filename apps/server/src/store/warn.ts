import type { StoreWant } from '@labstead/protocol';
import type { Around } from './around.ts';
import { PORT } from './fields.ts';
import { readSize, type StoreEntry } from './format.ts';
import type { Target } from './targets.ts';

const GIB = 2 ** 30;
const show = (bytes: number) =>
  bytes >= GIB ? `${Math.round((bytes / GIB) * 10) / 10} GB` : `${Math.round(bytes / 2 ** 20)} MB`;

export const wantsOf = (entry: StoreEntry, entries: StoreEntry[], around: Around): StoreWant[] =>
  Object.entries(entry.wants).map(([what, { what: why, must }]) => {
    const fits = entries.filter(({ offers, id }) => id !== entry.id && offers.includes(what));
    const here = fits.flatMap((one) => {
      const found = around.installed(one);
      return found ? [{ id: found.id, name: found.name }] : [];
    });
    return {
      ...{ what: what.replaceAll('-', ' '), why, must, here },
      choices: fits.map(({ id, name, logo }) => ({ id, name, logo: logo ?? id })),
    };
  });

export const portsOf = (entry: StoreEntry, values: Record<string, string>): number[] => [
  ...Object.entries(values).flatMap(([id, value]) => (id === PORT || id.startsWith('open-') ? [Number(value)] : [])),
  ...Object.values(entry.services).flatMap(({ open }) =>
    Object.values(open).flatMap(({ port, fixed }) => (fixed ? [port] : [])),
  ),
];

export const warningsFor = (
  entry: StoreEntry,
  { connection, machine }: Target,
  values: Record<string, string>,
  around: Around,
  wants: StoreWant[],
): string[] => {
  const warnings: string[] = [];
  const installed = around.installed(entry, connection);
  if (installed) warnings.push(`${entry.name} is already installed as ${installed.name}`);
  const { arch, memorySize, memoryUsed, name } = machine ?? {};
  if (arch && arch !== 'other' && !entry.processors.includes(arch))
    warnings.push(`There is no image of ${entry.name} for the ${arch} processor of ${name}`);
  const needed = readSize(entry.memory);
  const free = memorySize !== undefined && memoryUsed !== undefined ? memorySize - memoryUsed : undefined;
  if (free !== undefined && free < needed)
    warnings.push(`${entry.name} needs about ${show(needed)} of memory, and ${name} has ${show(free)} free`);
  const ports = around.ports(connection);
  for (const [id, value] of Object.entries(values)) {
    const owner = id === PORT || id.startsWith('open-') ? ports.get(Number(value)) : undefined;
    if (owner) warnings.push(`Port ${value} is used by ${owner}`);
  }
  for (const { port, fixed } of Object.values(entry.services).flatMap(({ open }) => Object.values(open)))
    if (fixed && ports.has(port))
      warnings.push(`${entry.name} needs port ${port}, which is used by ${ports.get(port)}`);
  for (const { what, must, here, choices } of wants)
    if (must && here.length === 0)
      warnings.push(
        `${entry.name} needs a ${what}, such as ${choices
          .slice(0, 3)
          .map((one) => one.name)
          .join(' or ')}`,
      );
  if (entry.address?.secure && values.address !== undefined && !values.address.startsWith('https://'))
    warnings.push(`${entry.name} only works over HTTPS. Enter the address it gets in the reverse proxy`);
  return warnings;
};
