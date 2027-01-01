const line = /^(blocky_[a-z_]+)(?:\{(.*)\})? ([\d.e+]+)$/;

export function readMetrics(text: string): { queries: number; blocked: number; listed: number } | undefined {
  const sums = { queries: 0, blocked: 0, listed: 0 };
  let found = false;
  for (const row of text.split('\n')) {
    const [, name, labels = '', value] = line.exec(row) ?? [];
    if (!name) continue;
    found = true;
    const count = Number(value);
    if (name === 'blocky_query_total') sums.queries += count;
    else if (name === 'blocky_response_total' && labels.includes('response_type="BLOCKED"')) sums.blocked += count;
    else if (name === 'blocky_denylist_cache_entries' || name === 'blocky_denylist_cache') sums.listed += count;
  }
  return found ? sums : undefined;
}
