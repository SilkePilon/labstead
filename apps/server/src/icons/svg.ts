const MOST_NESTED = 40;
const unsafe = /<script\b|<foreignObject\b|<iframe\b|javascript:|\son[a-z]{1,30}\s*=/i;
const opens =
  /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*){0,5}(?:<!DOCTYPE svg[^[>]*(?:\[[^\]]*\][^>]*)?>\s*)?(?:<!--[\s\S]*?-->\s*){0,5}<svg[\s>]/i;

export function tidySvg(given: string): string | null {
  const text = given.replace(/^\uFEFF/, '');
  if (!opens.test(text)) return null;
  if ((text.match(/<(script|foreignObject|svg)\b/gi) ?? []).length > MOST_NESTED) return null;
  const plain = text
    .replace(/<script\b[^>]*\/>/gi, '')
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\son[a-z]{1,30}\s*=\s*("[^"]*"|'[^']*')/gi, '')
    .replace(/\(\s*prefers-color-scheme\s*:\s*dark\s*\)/gi, '(min-width:0)')
    .replace(/\(\s*prefers-color-scheme\s*:\s*light\s*\)/gi, '(max-width:0)');
  return unsafe.test(plain) ? null : plain;
}
