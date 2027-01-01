import { box } from './box.ts';
import { models } from './models.ts';
import { site } from './site.ts';
import { wires } from './wires.ts';

const checks: Record<string, () => Promise<void>> = { ...wires, box, ...models, ...site };
const LIMIT = 30_000;

const attempt = async ([name, check]: [string, () => Promise<void>]) => {
  const late = new Promise<never>((_, fail) => setTimeout(() => fail(new Error('took too long')), LIMIT).unref());
  try {
    await Promise.race([check(), late]);
    return true;
  } catch (error) {
    process.stderr.write(`${name}: ${error instanceof Error ? error.stack : error}\n`);
    return false;
  }
};

const results = await Promise.all(Object.entries(checks).map(attempt));
const good = results.filter(Boolean).length;
process.stdout.write(`${good} of ${results.length} checks passed: ${Object.keys(checks).join(', ')}\n`);
process.exit(good === results.length ? 0 : 1);
