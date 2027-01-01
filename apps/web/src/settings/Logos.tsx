import { useMemo, useState } from 'react';
import { useCall, useEvery } from '../live/hooks';
import { useInside } from '../live/session';
import { Logo } from '../ui/logo';
import { Find } from '../ui/tabs';

const MOST = 48;
const slugOf = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const words = (slug: string) => slug.replaceAll('-', ' ');
const lists = ['app', 'machine', 'update'];

export const WEBSITE = 'website-icon';

interface Props {
  kind: string;
  id: string;
  logo?: string;
  chosen?: string;
  onPick: (logo: string) => void;
}
export function Logos({ kind, id, logo, chosen, onPick }: Props) {
  const [text, setText] = useState('');
  const [missing, setMissing] = useState<readonly string[]>([]);
  const items = useEvery(lists);
  const catalog = useInside((boot) => boot.catalog, null);
  const website = useCall('items.icon', { kind, id }, { fresh: 60_000 }).data?.logo;
  const store = useCall('store.apps', {}, { fresh: 600_000 }).data;
  const known = useMemo(() => {
    const all = [...items, ...(catalog ?? []), ...(store ?? [])].flatMap(({ logo: one }) =>
      typeof one === 'string' && /^[a-z0-9][a-z0-9-]*$/.test(one) ? one : [],
    );
    return [...new Set(all)].sort();
  }, [items.length, catalog, store]);
  const slug = slugOf(text);
  const offers = website && words(WEBSITE).includes(words(slug));
  const isWebsite = chosen === WEBSITE || (!chosen && logo === website);
  const typed = slug.length > 1 && !known.includes(slug) ? [slug] : [];
  const found = [...typed, ...known.filter((one) => words(one).includes(words(slug)))]
    .filter((one) => !missing.includes(one))
    .slice(0, MOST);
  return (
    <>
      <Find label="Search logos" value={text} onValueChange={setText} />
      <ul className="names-logos">
        {offers && (
          <li className="names-website">
            <button type="button" className="app-card" aria-pressed={isWebsite} onClick={() => onPick(WEBSITE)}>
              <Logo name={website} size={30} />
              Website icon
            </button>
          </li>
        )}
        {found.map((one) => (
          <li key={one}>
            <button
              type="button"
              className="app-card"
              aria-label={one}
              title={one}
              aria-pressed={logo === one}
              onErrorCapture={() => setMissing((list) => [...list, one])}
              onClick={() => onPick(one)}
            >
              <Logo name={one} size={24} />
            </button>
          </li>
        ))}
      </ul>
      {!found.length && !offers && <p className="none">No logo for “{text}”</p>}
    </>
  );
}
