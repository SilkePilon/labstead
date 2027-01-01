import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { inRoot } from './lib/paths.ts';
import { line } from './lib/print.ts';
import { run } from './lib/run.ts';

const SOURCE = 'https://models.dev/api.json';
const sources: Record<string, { from: string; times?: number; zero?: 'unknown'; skip?: RegExp }> = {
  mistral: { from: 'mistral' },
  groq: { from: 'groq' },
  deepseek: { from: 'deepseek', times: 2 },
  xai: { from: 'xai' },
  perplexity: { from: 'perplexity-agent' },
  together: { from: 'togetherai' },
  cerebras: { from: 'cerebras' },
  fireworks: { from: 'fireworks-ai' },
  cohere: { from: 'cohere', zero: 'unknown' },
  nvidia: { from: 'nvidia' },
  moonshot: { from: 'moonshotai' },
  zai: { from: 'zai' },
  qwen: { from: 'alibaba' },
  minimax: { from: 'minimax' },
  'azure-openai': { from: 'azure' },
  bedrock: { from: 'amazon-bedrock', skip: /:\d+$|^[a-z-]+\.[a-z]+\.|anthropic|gpt-\d/ },
};
interface Model {
  id: string;
  name: string;
  tool_call?: boolean;
  release_date?: string;
  status?: string;
  modalities?: { output?: string[] };
  cost?: { input?: number; output?: number; cache_read?: number };
}

const [given] = process.argv.slice(2);
const text = given
  ? await readFile(given, 'utf8')
  : await fetch(SOURCE, { signal: AbortSignal.timeout(60_000) }).then((answer) => answer.text());
const all = JSON.parse(text) as Record<string, { models: Record<string, Model> }>;
const folder = inRoot('plugins/_models/known');
await mkdir(folder, { recursive: true });
const at = new Date().toISOString().slice(0, 10);
const round = (value: number) => Number(value.toFixed(6));

for (const [id, { from, times = 1, zero, skip }] of Object.entries(sources)) {
  const list = Object.values(all[from]?.models ?? {})
    .filter((model) => !skip?.test(model.id))
    .sort((a, b) => a.id.localeCompare(b.id));
  if (!list.length) throw new Error(`${from} has no models`);
  const usable = (model: Model) => Boolean(model.tool_call && (model.modalities?.output ?? ['text']).includes('text'));
  const models = Object.fromEntries(
    list.filter(usable).map(({ id: model, name, release_date: since = '', status, cost }) => [
      model,
      {
        name,
        since,
        ...(cost?.input !== undefined && cost.output !== undefined && (cost.output > 0 || !zero)
          ? {
              price: [cost.input, cost.output, cost.cache_read].flatMap((one) =>
                one === undefined ? [] : round(one * times),
              ),
            }
          : {}),
        ...(status === 'deprecated' ? { old: true } : status ? { early: true } : {}),
      },
    ]),
  );
  const without = list.filter((model) => !usable(model)).map((model) => model.id);
  const known = JSON.stringify({ at, models, without });
  await writeFile(
    `${folder}/${id}.ts`,
    `import type { Known } from '../offer.ts';\n\nexport default ${known} satisfies Known as Known;\n`,
  );
  line(`${id}: ${Object.keys(models).length} models with tools, ${without.length} without`);
}
await run('node_modules/.bin/biome', ['check', '--write', 'plugins/_models/known']);
