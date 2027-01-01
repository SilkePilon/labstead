const exact: Record<string, string> = {
  'http-admin-interface-probing': 'Search for admin pages',
  'http-backdoors-attempts': 'Search for backdoors',
  'http-bad-user-agent': 'Bad bot',
  'http-crawl-non_statics': 'Aggressive crawling',
  'http-generic-bf': 'Password guessing',
  'http-open-proxy': 'Search for open proxies',
  'http-path-traversal-probing': 'Path traversal',
  'http-probing': 'Search for weak spots',
  'http-sensitive-files': 'Search for private files',
  'http-sqli-probing': 'SQL injection',
  'http-wordpress-scan': 'Search for WordPress',
  'http-wordpress_wpconfig': 'Search for WordPress',
  'http-xss-probing': 'Cross-site scripting',
  'iptables-scan-multi_ports': 'Port scan',
};
const names: Record<string, string> = { ssh: 'SSH', smb: 'SMB', http: 'Web', mysql: 'MySQL', pgsql: 'PostgreSQL' };
const first = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export function reasonOf(scenario: string): string {
  const byHand = /^manual '(.*)'/.exec(scenario)?.[1];
  if (byHand) return first(byHand);
  const name = scenario.replace(/^[^/]+\//, '');
  const known = exact[name];
  if (known) return known;
  const hole = /cve-\d{4}-\d+/i.exec(name)?.[0];
  if (hole) return `Attack with ${hole.toUpperCase()}`;
  const [service = '', ...rest] = name.split(/[-_]/);
  if (rest.includes('bf')) return `${names[service] ?? first(service)} password guessing`;
  return first(name.replace(/[-_]+/g, ' '));
}
