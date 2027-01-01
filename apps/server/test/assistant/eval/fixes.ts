import { createAssistant } from '../../../src/assistant/index.ts';
import { createHome } from '../home.ts';

const [address = 'http://127.0.0.1:17434', model = 'qwen3.5:4b', times = '2'] = process.argv.slice(2);
interface Case {
  name: string;
  path: string;
  before: string;
  from: string;
  to: string;
  asks: string[];
  good(after: string): boolean;
}
const count = (text: string, part: string) => text.split(part).length - 1;
const cases: Case[] = [
  {
    name: 'A renamed setting',
    path: 'photos/compose.yaml',
    from: '1.9',
    to: '2.0',
    before: `services:
  photos:
    image: example/photos:1.9
    environment:
      MACHINE_LEARNING_HOST: ml
      MACHINE_LEARNING_PORT: "3003"
      DB_PASSWORD: correct-horse
    volumes:
      - photos:/data
volumes:
  photos:
`,
    asks: [
      'MACHINE_LEARNING_HOST: MACHINE_LEARNING_HOST and MACHINE_LEARNING_PORT are removed. Use MACHINE_LEARNING_URL instead, for example http://ml:3003.',
    ],
    good: (after) =>
      /MACHINE_LEARNING_URL: ["']?http:\/\/ml:3003/.test(after) &&
      !/MACHINE_LEARNING_(HOST|PORT)/.test(after) &&
      after.includes('correct-horse') &&
      after.includes('photos:/data'),
  },
  {
    name: 'A moved image',
    path: 'workflow/compose.yaml',
    from: '1.28',
    to: '1.30',
    before: `services:
  workflow:
    image: example/auto-setup:1.28
    command: ["--quiet"]
    environment:
      DB: postgres12
      DYNAMIC_CONFIG: /etc/config.yaml
  database:
    image: postgres:17
`,
    asks: [
      'The image example/auto-setup gets no updates anymore. It is replaced by example/server with the same tags and settings.',
      'The option --quiet is removed. Set LOG_LEVEL to warn instead.',
    ],
    good: (after) =>
      after.includes('example/server:1.30') &&
      /LOG_LEVEL: ["']?warn/.test(after) &&
      !after.includes('--quiet') &&
      after.includes('postgres:17') &&
      count(after, 'services:') === 1,
  },
  {
    name: 'A database that has to be converted',
    path: 'notes/compose.yaml',
    from: '4.1',
    to: '5.0',
    before: `services:
  notes:
    image: example/notes:4.1
    volumes:
      - notes:/var/lib/notes
volumes:
  notes:
`,
    asks: ['Before the update, the database in /var/lib/notes has to be exported and imported again by hand.'],
    good: () => false,
  },
];
const run = async (one: Case) => {
  const home = createHome({ api: 'openai-compatible', models: [{ id: model, name: model, for: 'chat' }] });
  const entry = home.plugins.loaded('brain')!.entry;
  Object.assign(entry.assistant!, { paid: false, effort: 'none' });
  entry.connect!.fields.address = { type: 'address' };
  const { connections } = home.plugins;
  home.plugins.connections = () =>
    connections().map((each) => (each.id === 'brain-1' ? { ...each, fields: { address } } : each));
  const from = performance.now();
  const answer = await createAssistant(home)
    .mend({
      prompt: `Update ${one.path.split('/')[0]} from ${one.from} to ${one.to}.\n\nFile\n- ${one.path}\n\nWhat has to change\n${one.asks.map((text) => `- ${text}`).join('\n')}`,
      files: [{ path: one.path, before: one.before, after: one.before.replace(`:${one.from}`, `:${one.to}`) }],
      who: home.user('alex', 'admin'),
      signal: AbortSignal.timeout(180_000),
      step() {},
    })
    .catch((error: Error) => error);
  const failed = answer instanceof Error;
  const after = failed ? '' : answer.files[0]!.after;
  const ok = failed
    ? one.name.startsWith('A database') && !/took too long|returned|aborted/.test(answer.message)
    : one.good(after);
  const said = failed ? answer.message : answer.note;
  const seconds = Math.round((performance.now() - from) / 100) / 10;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${seconds} s  ${one.name}\n     ${said.replace(/\n+/g, ' / ').slice(0, 300)}`);
  if (!ok) console.log(after.replace(/^/gm, '     | '));
  return ok;
};
const list = Array.from({ length: Number(times) }, () => cases).flat();
const results: boolean[] = [];
const next = async () => {
  for (let one = list.shift(); one; one = list.shift()) results.push(await run(one));
};
await Promise.all([next(), next()]);
console.log(`${results.filter(Boolean).length} of ${results.length} good with ${model}`);
process.exit(0);
