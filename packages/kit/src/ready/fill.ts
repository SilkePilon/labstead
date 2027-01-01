import { KitError } from '../error.ts';
import { readFile } from '../file/read.ts';

export const SPEC_MARK = '"__LABSTEAD_FILE__"';

export function fromText(text: string, runner: { code: string }, name = 'plugin.yaml'): { code: string } {
  const parts = runner.code.split(SPEC_MARK);
  if (parts.length !== 2)
    throw new KitError('This is not the runner for plugins of one file', 'Use dist/plugins/_file.json');
  return { code: parts.join(JSON.stringify(JSON.stringify(readFile(name, text)))) };
}
