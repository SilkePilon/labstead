export const defaultStacks = [
  'proxy',
  'media',
  'dns',
  'monitoring',
  'home',
  'passwords',
  'homepage',
  'portainer',
  'dockge',
  'watchtower',
  'ntfy',
  'links',
  'tunnel',
  'notes',
  'filebrowser',
];

export const optionalStacks = ['documents', 'files', 'caddy', 'npm', 'zigbee'];

export function chooseStacks(extra: string[]): string[] {
  const unknown = extra.filter((name) => !optionalStacks.includes(name));
  if (unknown.length > 0)
    throw new Error(`Unknown group ${unknown.join(', ')}. Choose from ${optionalStacks.join(', ')}`);
  return [...defaultStacks, ...extra];
}
