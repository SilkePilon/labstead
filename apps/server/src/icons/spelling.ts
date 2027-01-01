const MOST_EXTRA = 6;
const LOUD = 5;

export const lettersOf = (text: string) =>
  text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
const raised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function isTechnical(name: string, ids: string[]): boolean {
  return ids
    .flatMap((id) => [id, ...id.split(/[/:]/)])
    .some((id) => {
      const words = id
        .replace(/[-_]\d+$/, '')
        .split(/[-_.]+/)
        .filter(Boolean);
      return [id, raised(id), raised(words.join(' ')), words.map(raised).join(' ')].includes(name);
    });
}

const isBetter = (text: string, name: string) =>
  text !== name &&
  text !== text.toLowerCase() &&
  (text !== text.toUpperCase() || lettersOf(text).length <= LOUD) &&
  text.length <= name.length + MOST_EXTRA;

export function spellingOf(name: string, seen: string[]): string | undefined {
  const wanted = lettersOf(name);
  if (!wanted) return undefined;
  return seen
    .flatMap((text) => [text, ...text.split(/\s+[-|·•–—:»]+\s+|:\s+/)])
    .map((text) => text.trim())
    .find((text) => lettersOf(text) === wanted && isBetter(text, name));
}
