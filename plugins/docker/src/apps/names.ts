import type { Group } from './group.ts';
import { readImage } from './image.ts';
import { readGiven } from './labels.ts';
import { isGeneric } from './services.ts';
import { keyOf, type Unit } from './unit.ts';

const vague = /^(app|web|www|server|main|frontend|backend|api|service|site|database|db|worker)$/i;

export function human(text: string): string {
  const plain = text
    .replace(/[-_]\d+$/, '')
    .replace(/[-_.]+/g, ' ')
    .trim();
  return plain === '' ? text : plain.charAt(0).toUpperCase() + plain.slice(1);
}

const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

function title({ labels, image }: Unit): string | undefined {
  const text = labels['org.opencontainers.image.title']?.trim();
  return text && text.length <= 30 && letters(text) === letters(readImage(image).base) && text !== text.toLowerCase()
    ? text
    : undefined;
}

const own = (unit: Unit, space: string | undefined) => {
  const key = keyOf(unit);
  return vague.test(key) && space ? space : key;
};

export function appName({ main, space, custom }: Group): string {
  const given = readGiven(main.labels).name;
  if (given) return given;
  if (custom && space) return human(space);
  if (main.service && !isGeneric(main.image)) return main.service.name;
  return title(main) ?? human(own(main, space));
}

export function nameGroups(groups: Group[]): Map<Group, string> {
  const names = new Map(groups.map((group) => [group, appName(group)]));
  const counts = new Map<string, number>();
  for (const name of names.values()) counts.set(name, (counts.get(name) ?? 0) + 1);
  for (const [group, name] of names) {
    if (counts.get(name) === 1 || letters(keyOf(group.main)) === letters(name)) continue;
    names.set(group, human(own(group.main, group.space)));
  }
  return names;
}
