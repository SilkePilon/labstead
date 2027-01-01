export function placeOf(address: string, usual: number): string {
  const bare = address
    .trim()
    .replace(/^[a-z][a-z0-9+]*:\/\//i, '')
    .replace(/^[^@/]*@/, '')
    .replace(/[/?].*$/, '');
  const [, host = bare, port] = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(bare) ?? [];
  return `${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}:${port ?? usual}`;
}
