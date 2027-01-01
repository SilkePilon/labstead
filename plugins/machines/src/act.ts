import type { Lab } from '@labstead/sdk';
import { codeOf } from './follow.ts';

export const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

const become =
  'root() { if [ "$(id -u)" = 0 ]; then "$@"; elif command -v sudo >/dev/null 2>&1; then sudo -n "$@"; else doas -n "$@"; fi; }\n';

export async function runAsRoot(lab: Pick<Lab, 'run'>, id: string, command: string): Promise<string> {
  const script = `${become}${command}`;
  const options = { input: script, timeout: '60s' };
  const { code, out, err } = await lab.run(id, 'sh', { ...options, root: true }).catch((error: unknown) => {
    if (codeOf(error) !== 'denied') throw error;
    return lab.run(id, 'sh', options);
  });
  if (code === 0) return out;
  const said = err.trim().split('\n').at(-1) ?? '';
  throw new Error(
    /password is required|not allowed|not permitted|Permission denied/i.test(said)
      ? 'This needs root rights on the machine'
      : said || `The command ended with code ${code}`,
  );
}
