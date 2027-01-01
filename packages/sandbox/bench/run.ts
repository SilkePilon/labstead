import { type Box, type Boxes, createBoxes, type PickPath, RawJson } from '../src/index.ts';
import { podList, typicalPlugin } from './fixtures.ts';

const COUNT = 40;
const ROUNDS = 15;
const POD_COUNT = 500;
const WARM_UP = 3;

const pods = podList(POD_COUNT);
const big = podList(Math.round((POD_COUNT * 2e6) / pods.length));
let answer = pods;

async function* lines() {
  for (let index = 0; index < 1000; index++)
    yield `2027-01-01T00:00:00Z web-${index} GET /status 200 in ${index % 90} ms`;
}

const start = (): Boxes =>
  createBoxes({
    onHostCall: async ({ name, args }) => {
      if (name === 'raw') return new RawJson(answer, (args[0] as PickPath[] | null) ?? undefined);
      return name === 'lines' ? lines() : null;
    },
    onLog: () => {},
  });

const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

async function time(work: () => Promise<unknown>, rounds = ROUNDS): Promise<number> {
  const values: number[] = [];
  for (let round = -WARM_UP; round < rounds; round++) {
    const startedAt = performance.now();
    await work();
    if (round >= 0) values.push(performance.now() - startedAt);
  }
  return middle(values);
}

const rssMb = () => {
  globalThis.gc?.();
  return process.memoryUsage().rss / 2 ** 20;
};

const report = (name: string, value: number, unit: string) =>
  console.log(`${name.padEnd(52)}${value.toFixed(2).padStart(9)} ${unit}`);

async function openMany(code: string, label: string): Promise<void> {
  const boxes = start();
  await boxes.open({ plugin: 'first', code: 'export default {}' });
  const before = rssMb();
  const startedAt = performance.now();
  const opened = await Promise.all(
    Array.from({ length: COUNT }, (_, index) => boxes.open({ plugin: `p${index}`, code: `${code}\n//${index}` })),
  );
  report(`open ${COUNT} ${label} boxes, in total`, performance.now() - startedAt, 'ms');
  report(`memory per ${label} box (resident)`, (rssMb() - before) / COUNT, 'MB');
  report(`memory per ${label} box (reserved)`, opened[0]!.usage().memoryBytes / 2 ** 20, 'MB');
  await boxes.close();
}

async function measureCalls(box: Box): Promise<void> {
  const many = 200;
  report(
    'call round trip',
    (await time(async () => {
      for (let i = 0; i < many; i++) await box.call(['echo'], [i]);
    })) / many,
    'ms',
  );
  report(
    'call with one host call inside',
    (await time(async () => {
      for (let i = 0; i < many; i++) await box.call(['host'], []);
    })) / many,
    'ms',
  );
  report('1,000 stream lines', await time(() => box.call(['lines'], [])), 'ms');
}

async function measureJson(box: Box): Promise<void> {
  answer = big;
  report(
    `parse ${(big.length / 1e6).toFixed(1)} MB of JSON inside the box`,
    await time(() => box.call(['parse'], [])),
    'ms',
  );
  report('same answer, picked outside, as rows', await time(() => box.call(['rows'], [true])), 'ms');
  report('same answer, parsed inside, as rows', await time(() => box.call(['rows'], [false])), 'ms');
  answer = pods;
  await box.call(['load'], []);
  report(`map and sort ${POD_COUNT} pods already in the box`, await time(() => box.call(['map'], [])), 'ms');
  report(
    `${POD_COUNT} pods (${(pods.length / 1e6).toFixed(1)} MB) to rows, parsed inside`,
    await time(() => box.call(['rows'], [false])),
    'ms',
  );
  report(`${POD_COUNT} pods to rows, picked outside`, await time(() => box.call(['rows'], [true])), 'ms');
  report('box size after this', box.usage().memoryBytes / 2 ** 20, 'MB');
}

const coldAt = performance.now();
const boxes = start();
await boxes.open({ plugin: 'first', code: 'export default {}' });
report('start the worker and the first box', performance.now() - coldAt, 'ms');
const code = typicalPlugin();
await boxes.open({ plugin: 'warm', code });
report(
  'open a 60 KB plugin again (bytecode known)',
  await time(async () => (await boxes.open({ plugin: 'again', code })).close()),
  'ms',
);
let fresh = 0;
report(
  'open a 60 KB plugin for the first time',
  await time(async () => (await boxes.open({ plugin: 'new', code: `${code}\n//x${fresh++}` })).close()),
  'ms',
);
await measureCalls(await boxes.open({ plugin: 'calls', code }));
await measureJson(await boxes.open({ plugin: 'json', code }));
await boxes.close();
await openMany('export default {}', 'empty');
await openMany(code, '60 KB');
