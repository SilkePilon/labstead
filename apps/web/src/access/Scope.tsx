import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useItems } from '../live/hooks';
import { byAge } from '../live/lab';
import { Icon } from '../ui/icon';
import { Light, useGlow } from '../ui/light';
import { AppMark } from '../ui/logo';

const SHOWN = 9;
const FOLLOW = 460;
const slide = { type: 'spring', visualDuration: 0.34, bounce: 0 } as const;
const lit = (_: number, v: number) => 0.1 + 0.7 * v;

function App({ name, logo, on, onPick }: { name: string; logo: string | undefined; on: boolean; onPick: () => void }) {
  const look = useGlow(lit);
  return (
    <button type="button" className="acc-app" aria-pressed={on} onClick={onPick}>
      <span className="acc-face">
        <Light on={on} look={look} />
        <AppMark name={logo} label={name} size={34} />
      </span>
      <span className="cut">{name}</span>
    </button>
  );
}
function All({ on, onPick }: { on: boolean; onPick: () => void }) {
  const look = useGlow(lit);
  return (
    <button type="button" className="acc-app" aria-pressed={on} onClick={onPick}>
      <span className="acc-face acc-all">
        <Light on={on} look={look} />
        <Icon name="apps" size={18} />
      </span>
      <span className="cut">All apps</span>
    </button>
  );
}

export function Scope({
  apps,
  onChange,
  fixed,
  always,
}: {
  apps: string[] | null;
  onChange: (apps: string[] | null) => void;
  fixed?: boolean;
  always?: boolean;
}) {
  const [open, setOpen] = useState(Boolean(always));
  const box = useRef<HTMLElement>(null);
  const list = [...useItems('app').items].sort(byAge);
  useEffect(() => {
    if (!open || always) return;
    const scroller = box.current!.closest('.up-scroll')!;
    const until = performance.now() + FOLLOW;
    let frame = 0;
    const follow = () => {
      const card = box.current!.getBoundingClientRect();
      const view = scroller.getBoundingClientRect();
      const step = Math.min(card.top - view.top - 14, card.bottom - view.bottom + 20);
      if (step > 0) scroller.scrollTop += step;
      if (performance.now() < until) frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [open]);
  const chosen = apps ? list.filter(({ id }) => apps.includes(id)) : list;
  const count = apps?.length ?? 0;
  const more = chosen.length - SHOWN;
  const pick = (id: string) => {
    const now = apps ?? list.map((app) => app.id);
    const next = now.includes(id) ? now.filter((one) => one !== id) : [...now, id];
    onChange(list.every((app) => next.includes(app.id)) ? null : next);
  };
  const head = (
    <>
      <Icon name="apps" size={16} />
      <b>{!apps ? 'All apps' : count ? `${count} ${count === 1 ? 'app' : 'apps'}` : 'No apps'}</b>
      <span className="cut">{!apps ? 'Includes new apps' : count ? 'Other apps stay hidden' : ''}</span>
      <span className="up-fleet">
        {chosen.slice(0, more === 1 ? SHOWN + 1 : SHOWN).map((app) => (
          <AppMark key={app.id} name={app.logo} label={app.name} size={26} />
        ))}
        {more > 1 && <span className="acc-more tab">+{more}</span>}
      </span>
    </>
  );
  return (
    <section
      ref={box}
      className="file acc-scope"
      data-open={open || undefined}
      data-always={always || undefined}
      aria-label="Apps"
    >
      {fixed || always ? (
        <div className="file-head">{head}</div>
      ) : (
        <button
          type="button"
          className="file-head"
          aria-expanded={open}
          aria-label="Select apps"
          onClick={() => setOpen(!open)}
        >
          {head}
          <Icon name="fold" size={16} weight={1.8} className="file-fold" />
        </button>
      )}
      <AnimatePresence initial={false}>
        {open && !fixed && (
          <motion.div
            key="apps"
            className="file-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={slide}
          >
            <div className="acc-apps">
              <All on={!apps} onPick={() => onChange(apps ? null : [])} />
              {list.map((app) => (
                <App
                  key={app.id}
                  name={app.name}
                  logo={app.logo}
                  on={!apps || apps.includes(app.id)}
                  onPick={() => pick(app.id)}
                />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
