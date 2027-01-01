const probe = document.createElement('div');
probe.style.cssText =
  'position: absolute; visibility: hidden; width: 60px; height: 60px; overflow: auto; scrollbar-gutter: stable; scrollbar-width: thin';
document.body.append(probe);
document.documentElement.style.setProperty('--scrollbar', `${probe.offsetWidth - probe.clientWidth}px`);
probe.remove();

const TIME = 360;
const EDGE = 2;
const WAITING = 240;
const isPhone = () => innerWidth <= 760;
const pixels = (value: string) => Number.parseFloat(value) || 0;
const lastHeight = new Map<string, number>();
const nameOf = (sheet: HTMLElement) => sheet.className;
const goal = (sheet: HTMLElement) => sheet.querySelector<HTMLElement>(':scope > .goal')!;
export const goalOf = (sheet: HTMLElement) => goal(sheet).offsetHeight;
export function keepTop(sheet: HTMLElement, anew = false) {
  if (anew) sheet.style.removeProperty('--keep');
  sheet.style.setProperty('--keep', getComputedStyle(goal(sheet)).marginTop);
}

function naturalHeight(box: HTMLElement) {
  const { style } = box;
  const { flex, height, minHeight, overflow } = style;
  const at = box.scrollTop;
  style.flex = 'none';
  style.height = style.minHeight = '0px';
  style.overflow = 'hidden';
  const natural = box.scrollHeight;
  Object.assign(style, { flex, height, minHeight, overflow });
  if (box.scrollTop !== at) box.scrollTop = at;
  return natural;
}

const PROBE = 480;
function columnsHeight(body: HTMLElement) {
  const { style } = body;
  const { flex, height } = style;
  style.flex = 'none';
  style.height = `${PROBE}px`;
  const boxes = scrollersIn(body);
  const needs = boxes.map((box) => PROBE - box.clientHeight + naturalHeight(box));
  Object.assign(style, { flex, height });
  return needs.length ? Math.max(...needs) : naturalHeight(body);
}

const inner =
  '.up-list, .up-scroll, .up-rules, .names-list, .names-logos, .logs-list, .maker-lines, .waste-paths, .edit';
const scrolls = (box: Element) => /auto|scroll/.test(getComputedStyle(box).overflowY);
const scrollersIn = (body: HTMLElement) => [...body.querySelectorAll<HTMLElement>(inner)].filter(scrolls);
const hasColumns = (body: HTMLElement) => getComputedStyle(body).getPropertyValue('--columns').trim() === '1';

function contentHeight(body: HTMLElement) {
  if (hasColumns(body)) return columnsHeight(body);
  return scrolls(body) ? naturalHeight(body) : null;
}

export function markEdge(box: HTMLElement) {
  const more = box.scrollHeight - box.clientHeight - box.scrollTop > EDGE;
  if (box.hasAttribute('data-more') !== more) box.toggleAttribute('data-more', more);
}

const timers = new WeakMap<HTMLElement, number>();
function holdScrollbar(box: HTMLElement) {
  clearTimeout(timers.get(box));
  box.style.overflowY = 'hidden';
  timers.set(
    box,
    window.setTimeout(() => {
      box.style.overflowY = '';
      markEdge(box);
    }, TIME),
  );
}

export function fitSheet(body: HTMLElement, loading: boolean) {
  const sheet = body.closest<HTMLElement>('.sheet');
  if (!sheet) return;
  const name = nameOf(sheet);
  const isSearching = () => Boolean(sheet.querySelector('.find.used'));
  let first = true;

  const setHeight = (height: number | null) => {
    if (height === null) return sheet.style.removeProperty('--fit');
    sheet.style.setProperty('--fit', `${height}px`);
  };
  const fit = (anew = false) => {
    if (sheet.hasAttribute('data-left')) return;
    clearTimeout(timers.get(body));
    body.style.overflowY = '';
    const before = sheet.offsetHeight;
    const content = contentHeight(body);
    if (content === null) setHeight(null);
    else {
      const rest = [...body.parentElement!.children].reduce(
        (sum, one) => sum + (one === body || one.matches('.fold') ? 0 : (one as HTMLElement).offsetHeight),
        0,
      );
      const least = pixels(getComputedStyle(body).getPropertyValue('--least'));
      const needs = Math.max(least, Math.ceil(rest + content));
      const now = pixels(sheet.style.getPropertyValue('--fit'));
      if (loading) setHeight(Math.max(needs, lastHeight.get(name) ?? WAITING));
      else if (!isSearching() || needs > now) setHeight(needs);
      if (!loading) lastHeight.set(name, needs);
    }
    keepTop(sheet, anew);
    if (!first && goalOf(sheet) > before + 1 && !isPhone()) holdScrollbar(body);
    first = false;
    for (const box of [body, ...scrollersIn(body)]) markEdge(box);
  };

  const sizes = new ResizeObserver(() => fit());
  const follow = () => {
    sizes.disconnect();
    for (const box of [body, ...scrollersIn(body)]) for (const one of [box, ...box.children]) sizes.observe(one);
  };
  const nodes = new MutationObserver(follow);
  const resized = () => fit(true);
  const scrolled = ({ target }: Event) => target instanceof HTMLElement && markEdge(target);
  fit();
  follow();
  nodes.observe(body, { childList: true, subtree: hasColumns(body) });
  body.addEventListener('scroll', scrolled, { capture: true, passive: true });
  addEventListener('resize', resized);
  return () => {
    sizes.disconnect();
    nodes.disconnect();
    body.removeEventListener('scroll', scrolled, { capture: true });
    removeEventListener('resize', resized);
  };
}
