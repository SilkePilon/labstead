import { HostError } from '@labstead/sdk/runtime';

export const quote = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;

export const quotePath = (path: string): string => {
  if (path === '~') return '"$HOME"';
  return path.startsWith('~/') ? `"$HOME"/${quote(path.slice(2))}` : quote(path);
};

export function writeVariables(env: Record<string, string> = {}): string {
  return Object.entries(env)
    .map(([name, value]) => {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new HostError('input', `${name} is not a name for a variable`);
      return `export ${name}=${quote(`${value}`)}; `;
    })
    .join('');
}
