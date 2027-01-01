import type { Plugin } from '@labstead/sdk';
import type { Problem } from '@labstead/sdk/check';

const TIMEOUT = 20_000;
const browser = { 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140', accept: 'text/html,*/*' };

export const linksOf = (plugin: Plugin): [where: string, url: string][] => {
  const { guide } = plugin.connect ?? {};
  const links: [string, string | undefined][] = [
    ['connect.guide.docs', guide?.docs],
    ['connect.guide.open.url', guide?.open?.url],
  ];
  return links.filter((link): link is [string, string] => link[1] !== undefined);
};

const hasPlace = (html: string, id: string) =>
  [`id="${id}"`, `id='${id}'`, `id=${id}`, `name="${id}"`].some((text) => html.includes(text));

export async function checkLink(where: string, url: string): Promise<Problem[]> {
  try {
    const answer = await fetch(url, { headers: browser, signal: AbortSignal.timeout(TIMEOUT) });
    if ([401, 403, 429].includes(answer.status)) {
      return [
        { level: 'warn', where, text: `${url} refuses automatic visits (${answer.status})`, fix: 'Open it by hand' },
      ];
    }
    if (!answer.ok)
      return [
        { level: 'error', where, text: `${url} answers ${answer.status}`, fix: 'Find the page that replaced it' },
      ];
    const place = decodeURIComponent(new URL(url).hash.slice(1));
    if (place === '' || place.startsWith('/') || hasPlace(await answer.text(), place)) return [];
    return [{ level: 'warn', where, text: `${url} has no place "${place}"`, fix: 'Check the part after #' }];
  } catch (error) {
    return [
      { level: 'error', where, text: `${url} does not answer (${error instanceof Error ? error.name : 'unknown'})` },
    ];
  }
}
