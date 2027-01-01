import { useMemo, useState } from 'react';
import { useFormat } from '../format';
import { Find } from '../ui/tabs';

const FEW = 12;
const MOST = 200;
export function useMany<T>(list: readonly T[], name: string, textOf: (item: T) => string) {
  const format = useFormat();
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const found = useMemo(
    () => (words ? list.filter((item) => textOf(item).toLowerCase().includes(words)) : list),
    [list, words],
  );
  const left = found.length - MOST;
  return {
    list: found.slice(0, MOST),
    words,
    bar: list.length > FEW && <Find label={`Search ${name}`} value={find} onValueChange={setFind} />,
    end:
      words && !found.length ? (
        <p className="none">No results for “{find}”</p>
      ) : left > 0 ? (
        <p className="none">{format.plural(left, 'more result')}, search to narrow down</p>
      ) : null,
  };
}
