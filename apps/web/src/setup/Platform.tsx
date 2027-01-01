import type { Platform as Found } from '@labstead/protocol';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { still } from '../dither/engine';
import { useFormat } from '../format';
import { run } from '../live/call';
import { useDoc } from '../live/hooks';
import { Line, marked } from '../plugins/Guide';
import { useCatalog, useEveryPlugin } from '../plugins/use-plugins';
import { pulse } from '../state/ui';
import { Act } from '../ui/act';
import { Icon } from '../ui/icon';
import { AddPlugin } from './AddPlugin';
import { Choose } from './Choose';
import { Tile } from './Tile';
import { trip } from './trip';

const CHECK = 380;
const glide = { type: 'spring', visualDuration: 0.5, bounce: 0 } as const;
const isSettled = ({ state }: Found) => state === 'found' || state === 'missing';
export const mainOf = (platforms: readonly Found[], main: string | null) =>
  platforms.find(({ id }) => id === main) ?? platforms.find(({ state }) => state === 'found');

function useScan(platforms: readonly Found[]) {
  const seen = trip.use((now) => now.platformSeen);
  const [at, setAt] = useState(seen ? platforms.length : 0);
  const over = platforms.length > 0 && (seen || at >= platforms.length);
  const next = platforms[at];
  const goes = !over && next !== undefined && isSettled(next);
  useEffect(() => {
    if (!goes) return;
    const timer = setTimeout(() => setAt(at + 1), still() ? 0 : CHECK);
    return () => clearTimeout(timer);
  }, [goes, at]);
  useEffect(() => {
    if (!over || seen) return;
    trip.set({ platformSeen: true });
    if (!still()) pulse();
  }, [over, seen]);
  return over;
}

function Missing({ platform }: { platform: Found }) {
  const plugin = useCatalog().find(({ id }) => id === platform.plugin);
  const { missing } = platform;
  const checking = !isSettled(platform);
  const again = () => run('discovery.scan', { network: false });
  const address = missing?.reason === 'address' || !missing?.steps.length;
  return (
    <>
      <h2>{missing ? marked(missing.text) : checking ? `Checking ${platform.name}…` : platform.name}</h2>
      {missing && missing.steps.length > 0 && (
        <ol className="lack">
          {missing.steps.map(({ text, copy }, i) => (
            <li key={text}>
              <span className="tab" aria-hidden>
                {i + 1}
              </span>
              <div>
                <p>{marked(text)}</p>
                {copy && <Line text={copy} />}
              </div>
            </li>
          ))}
        </ol>
      )}
      {address && plugin ? (
        <AddPlugin plugin={plugin} plain={Boolean(missing?.steps.length)} />
      ) : (
        <div className="lack-foot">
          <Act main id={`check ${platform.id}`} label="Check again" done="Checked" start={again} />
        </div>
      )}
    </>
  );
}

function Lack({ platforms, first, onBack }: { platforms: readonly Found[]; first?: string; onBack?: () => void }) {
  const list = platforms.filter(({ state }) => state !== 'found');
  const [picked, setPicked] = useState(first);
  const now =
    list.find(({ id }) => id === picked) ??
    list.find(({ missing }) => missing && !['missing', 'address'].includes(missing.reason)) ??
    list[0];
  if (!now) return null;
  return (
    <div className="base-lack">
      <Choose
        label="Platform"
        options={list.map(({ id, name, logo }) => ({ id, name, logo }))}
        value={now.id}
        onPick={setPicked}
      >
        <Missing platform={now} />
      </Choose>
      {onBack && (
        <button type="button" className="key-help" onClick={onBack}>
          <Icon name="back" size={15} weight={1.8} /> Back
        </button>
      )}
    </div>
  );
}

const useNumbers = () => {
  const format = useFormat();
  return (platform: Found) =>
    (platform.numbers ?? []).slice(0, 3).map(({ label, value, unit }) => ({
      label,
      text: unit === 'bytes' ? format.memory(value) : value.toLocaleString('en-US'),
    }));
};
const soft = { duration: 0.28, ease: [0.2, 0, 0, 1] } as const;

function Cards({ found, over }: { found: readonly Found[]; over: boolean }) {
  const numbers = useNumbers();
  const list = over ? found : [undefined];
  return (
    <div className="scan-one" data-many={found.length > 1 || undefined}>
      {list.map((platform, i) => (
        <motion.section
          key={i}
          layout
          transition={glide}
          className="scan-card"
          data-open={platform ? '' : undefined}
          style={{ borderRadius: 28 }}
          aria-label={platform?.name ?? 'Scan'}
        >
          <motion.span layout="position" transition={glide} className="scan-hold">
            <Tile platform={platform} size={104} busy={!platform} soft />
          </motion.span>
          {platform && (
            <motion.div
              layout="position"
              className="scan-says"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ ...soft, delay: 0.22 }}
            >
              <h2>{platform.name}</h2>
              <p>{platform.version ?? platform.found ?? 'Connected'}</p>
              <dl>
                {numbers(platform).map(({ label, text }) => (
                  <div key={label}>
                    <dd className="tab">{text}</dd>
                    <dt>{label}</dt>
                  </div>
                ))}
              </dl>
            </motion.div>
          )}
        </motion.section>
      ))}
    </div>
  );
}

export function Platform() {
  const discovery = useDoc('discovery');
  const shown = useCatalog();
  const every = useEveryPlugin();
  const platforms = useMemo(
    () =>
      (discovery?.platforms ?? []).filter(({ plugin }) => {
        const entry = every.find(({ id }) => id === plugin);
        return !entry || shown.includes(entry);
      }),
    [discovery?.platforms, shown, every],
  );
  const over = useScan(platforms);
  const main = over ? mainOf(platforms, discovery?.main ?? null) : undefined;
  const [adding, setAdding] = useState<string | null>(null);
  const before = useRef(main?.id);
  useEffect(() => {
    if (main && main.id !== before.current) setAdding(null);
    before.current = main?.id;
  }, [main?.id]);

  if (over && (!main || adding))
    return <Lack platforms={platforms} first={adding ?? undefined} onBack={main ? () => setAdding(null) : undefined} />;
  const found = main ? [main, ...platforms.filter(({ state, id }) => state === 'found' && id !== main.id)] : [];
  const other = platforms.find(({ state }) => state !== 'found');
  return (
    <>
      <Cards found={found} over={over} />
      <p className="scan-more" data-seen={over || undefined} inert={!over}>
        <button type="button" onClick={() => other && setAdding(other.id)}>
          <Icon name="plus" size={16} /> Add platform
        </button>
      </p>
    </>
  );
}
