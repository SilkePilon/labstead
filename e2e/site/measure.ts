export interface Measured {
  top: number;
  height: number;
  faults: string[];
}

export function measure(): Measured | null {
  const sheets = document.querySelectorAll<HTMLElement>('.sheet');
  const sheet = sheets[sheets.length - 1];
  const body = sheet?.querySelector<HTMLElement>('.view-body');
  if (!sheet || !body) return null;
  const faults: string[] = [];
  const phone = innerWidth <= 760;
  const box = sheet.getBoundingClientRect();
  const inside = body.getBoundingClientRect();
  const style = (node: Element) => getComputedStyle(node);
  const short = (text: string) => text.trim().replace(/\s+/g, ' ').slice(0, 60);
  const isSeen = (node: Element) => node.checkVisibility({ visibilityProperty: true });
  const room = phone ? innerHeight - 28 : innerHeight - 24 - box.top;
  const isFull = box.height >= Math.floor(room) - 2;

  if (body.hasAttribute('aria-busy')) faults.push('keeps loading');

  if (box.top < (phone ? 27 : 23) || box.bottom > innerHeight - (phone ? -1 : 23))
    faults.push(`outside the screen: ${Math.round(box.top)} to ${Math.round(box.bottom)}`);

  const scrollers = [body, ...body.querySelectorAll<HTMLElement>('*')].filter(
    (node) => /auto|scroll/.test(style(node).overflowY) && node.scrollHeight > node.clientHeight + 2 && isSeen(node),
  );
  for (const one of scrollers) {
    const rect = one.getBoundingClientRect();
    const hidden = one.scrollHeight - one.clientHeight;
    const capped = style(one).maxHeight !== 'none';
    if (!isFull && !capped && !body.matches('.logs-body') && !one.closest('textarea, .edit, .xterm'))
      faults.push(
        `cut: ${hidden} px more in ${one.className || one.tagName}, room for ${Math.round(room - box.height)}`,
      );
    if (style(one).maskImage === 'none' && !one.matches('textarea, .xterm *') && rect.height > 40)
      faults.push(`no soft edge on ${one.className || one.tagName}`);
  }

  const clipOf = (node: Element) => {
    for (let up = node.parentElement; up && up !== sheet.parentElement; up = up.parentElement) {
      const { overflowX, overflowY } = style(up);
      if (/auto|scroll/.test(overflowX + overflowY)) return null;
      if (/hidden|clip/.test(overflowX + overflowY)) return up;
    }
    return null;
  };
  let bottom = body.getBoundingClientRect().top;
  const words: { text: string; rect: DOMRect; card: Element | null }[] = [];
  const walker = document.createTreeWalker(sheet, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement!;
    const text = short(node.textContent ?? '');
    if (!text || !isSeen(parent) || parent.closest('.ghost, [aria-hidden=true], .plug-shelf, style, script')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rect = range.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) continue;
    if (body.contains(parent)) bottom = Math.max(bottom, rect.bottom);
    const own = style(parent);
    const clip = /hidden|clip/.test(own.overflowX) ? parent : clipOf(parent);
    if (!clip || clip === sheet || clip === body) continue;
    const edge = clip.getBoundingClientRect();
    if (edge.width < 3 || edge.height < 3) continue;
    const dots = own.textOverflow === 'ellipsis' || style(clip).textOverflow === 'ellipsis';
    const over = Math.max(rect.right - edge.right, edge.left - rect.left);
    if (over > 1.5 && (!dots || text.length < 24)) faults.push(`cut text “${text}”, ${Math.round(over)} px`);
    const below = Math.max(rect.bottom - 3 - edge.bottom, edge.top - rect.top - 3);
    const clamped = style(clip).webkitLineClamp !== 'none';
    if (below > 1.5 && !clamped) faults.push(`cut below “${text}”, ${Math.round(below)} px`);
    const shown = new DOMRect(
      Math.max(rect.left, edge.left),
      Math.max(rect.top, edge.top),
      Math.min(rect.right, edge.right) - Math.max(rect.left, edge.left),
      Math.min(rect.bottom, edge.bottom) - Math.max(rect.top, edge.top),
    );
    words.push({ text, rect: shown, card: parent.closest('.set-card, .face, li') });
  }
  for (let i = 0; i < words.length; i++)
    for (let j = i + 1; j < words.length && j < i + 14; j++) {
      const [a, b] = [words[i]!, words[j]!];
      if (!a.card || a.card !== b.card) continue;
      const wide = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
      const tall = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
      if (wide > 4 && tall > 6) faults.push(`“${a.text}” lies on “${b.text}”`);
    }

  for (const node of body.querySelectorAll<HTMLElement>('*')) {
    if (!isSeen(node)) continue;
    const { backgroundColor, backgroundImage } = style(node);
    const solid = backgroundImage !== 'none' || !/rgba?\(0, 0, 0, 0\)|transparent/.test(backgroundColor);
    if (!solid && !node.matches('svg, canvas, img, button, input, textarea')) continue;
    const rect = node.getBoundingClientRect();
    if (rect.height > 1 && rect.width > 1) bottom = Math.max(bottom, rect.bottom);
  }
  const empty = Math.round(inside.bottom - bottom);
  const most = body.querySelector('.none') ? 72 : 44;
  const isOwnSize = body.querySelector('.logs-list, .edit, .xterm, .file-tab') || body.matches('.logs-body');
  const wide = body.scrollWidth - body.clientWidth;
  if (wide > 2) faults.push(`wider than the window by ${wide} px`);
  if (!phone && !isOwnSize && empty > most && !sheet.querySelector('.find.used'))
    faults.push(`empty strip of ${empty} px`);
  return { top: Math.round(box.top), height: Math.round(box.height), faults: [...new Set(faults)] };
}
