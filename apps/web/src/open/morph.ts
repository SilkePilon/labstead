const EASE = 'cubic-bezier(.32,.72,0,1)';
const OPEN = 440;
const CLOSE = 400;

export const sourceOf = (from: string | null) =>
  from
    ? (document.querySelector<HTMLElement>(`[data-from="${CSS.escape(from)}"]`) ??
      document.querySelector<HTMLElement>(`[data-widget="${CSS.escape(from)}"]`))
    : null;

function picture(ghost: HTMLElement, source: HTMLElement) {
  const box = source.getBoundingClientRect();
  const real = source.matches('[data-widget]') ? source.querySelector<HTMLElement>(':scope > .inside') : source;
  if (!real) return;
  const copy = real.cloneNode(true) as HTMLElement;
  const seen = real.querySelectorAll('canvas');
  copy.querySelectorAll('canvas').forEach((canvas, i) => {
    if (seen[i]!.width && seen[i]!.height) canvas.getContext('2d')?.drawImage(seen[i]!, 0, 0);
  });
  for (const node of [copy, ...copy.querySelectorAll<HTMLElement>('[data-from]')]) node.removeAttribute('data-from');
  copy.style.visibility = 'visible';
  ghost.style.width = `${box.width}px`;
  ghost.style.height = `${box.height}px`;
  ghost.replaceChildren(copy);
}

function shapes(sheet: HTMLElement, source: HTMLElement | null) {
  const start = source?.getBoundingClientRect();
  if (!start || start.width < 2 || start.bottom < 0 || start.top > innerHeight) return null;
  const end = sheet.getBoundingClientRect();
  const round = start.width < 120 ? start.width * 0.28 : 20;
  return {
    small: {
      transform: `translate(${start.left - end.left}px, ${start.top - end.top}px)`,
      clipPath: `inset(0px ${Math.max(0, end.width - start.width)}px ${Math.max(0, end.height - start.height)}px 0px round ${round}px ${round}px ${round}px ${round}px)`,
    },
    big: {
      transform: 'translate(0px, 0px)',
      clipPath:
        innerWidth <= 760
          ? 'inset(0px 0px 0px 0px round 24px 24px 0px 0px)'
          : 'inset(0px 0px 0px 0px round 24px 24px 24px 24px)',
    },
  };
}

interface Parts {
  sheet: HTMLElement;
  view: HTMLElement;
  ghost: HTMLElement;
  from: string | null;
}

export function grow({ sheet, view, ghost, from }: Parts) {
  const source = sourceOf(from);
  const shape = shapes(sheet, source);
  if (!source || !shape) {
    sheet.animate(
      [
        { opacity: 0, transform: 'translateY(14px) scale(.985)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 260, easing: EASE },
    );
    return;
  }
  picture(ghost, source);
  source.style.visibility = 'hidden';
  sheet.animate([shape.small, shape.big], { duration: OPEN, easing: EASE });
  view.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 170, delay: 40, easing: 'ease-out', fill: 'backwards' });
  ghost.animate([{ opacity: 1 }, { opacity: 1, offset: 0.35 }, { opacity: 0 }], {
    duration: 170,
    easing: 'linear',
    fill: 'forwards',
  }).onfinish = () => ghost.replaceChildren();
}

export function shrink({ sheet, view, ghost, from }: Parts, veil: HTMLElement | null, done: () => void) {
  const runs: (Animation | undefined)[] = [];
  let over = false;
  const end = () => {
    over = true;
    if (source) source.style.visibility = '';
    done();
  };
  const undo = () => {
    if (over) return;
    for (const run of runs) run?.cancel();
    ghost.replaceChildren();
    if (source) source.style.visibility = '';
  };
  const source = sourceOf(from);
  const live = getComputedStyle(sheet);
  const now = { transform: live.transform, clipPath: live.clipPath };
  const seen = getComputedStyle(view).opacity;
  for (const node of [sheet, view, ghost]) for (const run of node.getAnimations()) run.cancel();
  const shape = shapes(sheet, source);
  runs.push(veil?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: 'ease-out', fill: 'forwards' }));
  if (!source || !shape) {
    const fade = sheet.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(10px) scale(.985)' },
      ],
      { duration: 170, easing: 'ease-in', fill: 'forwards' },
    );
    fade.onfinish = end;
    runs.push(fade);
    return undo;
  }
  picture(ghost, source);
  runs.push(
    view.animate([{ opacity: seen }, { opacity: seen, offset: 0.3 }, { opacity: 0 }], {
      duration: 170,
      easing: 'linear',
      fill: 'forwards',
    }),
  );
  runs.push(
    ghost.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay: 50, easing: 'ease-out', fill: 'both' }),
  );
  const start = {
    transform: now.transform === 'none' ? shape.big.transform : now.transform,
    clipPath: now.clipPath === 'none' ? shape.big.clipPath : now.clipPath,
  };
  const fold = sheet.animate([start, shape.small], { duration: CLOSE, easing: EASE, fill: 'forwards' });
  fold.onfinish = end;
  runs.push(fold);
  return undo;
}
