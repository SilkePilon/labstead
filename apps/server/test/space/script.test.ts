import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { scriptFor } from '../../src/space/script/index.ts';
import { type Row, readLine } from '../../src/space/script/read.ts';

const images: Record<string, string> = process.env.LABSTEAD_CONTAINERS
  ? {
      busybox: 'alpine:3.25',
      debian: 'node:26-slim',
      arch: 'archlinux:latest',
      bsd: 'mirror.gcr.io/chimeralinux/chimera',
    }
  : {};
const folders: string[] = [];
afterAll(() => Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true }))));

const sh = (command: string[], input: string) =>
  new Promise<string>((resolve, reject) => {
    const child = spawn(command[0]!, command.slice(1), { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.setEncoding('utf8').on('data', (text) => (out += text));
    child.stderr.setEncoding('utf8').on('data', (text) => (out += text));
    child.on('error', reject).on('close', () => resolve(out));
    child.stdin.end(input);
  });

const old = '202001010000';
const make = (home: string) => `
set -e
H='${home}'
cd "$H"
mk() { dd if=/dev/zero of="$1" bs=1024 count="$2" 2>/dev/null; }
mkdir -p media/tv "media/Movies/It's 50% [off] * (2001)" var/log/app var/cache/apt/archives/partial dl/complete deep/1/2/3/4/5/6/7/8/9 inner lost+found out
mk "media/Movies/It's 50% [off] * (2001)/a|b	tab.mkv" 2048
mk 'media/tv/back\\slash\\101.mkv' 1500
mkdir -p "media/tv/new
line|d|9|9|9|9|1|1|1|/etc"
mk "media/tv/new
line|d|9|9|9|9|1|1|1|/etc/in.bin" 1100
mk dl/complete/linked.mkv 3000
ln dl/complete/linked.mkv media/tv/linked.mkv
ln -s /etc media/etc-link
ln -s "$H/media" dl/loop
mk deep/1/2/3/4/5/6/7/8/9/bottom.bin 1300
mk inner/hidden.bin 5000
mk var/cache/apt/archives/x_1.deb 1400
mk var/cache/apt/archives/lock 1
for f in a.log a.log.1 a.log.2.gz b-20200101.gz notes.txt photo.1; do mk "var/log/app/$f" 64; touch -t ${old} "var/log/app/$f"; done
mk var/log/app/new.log.1 64
mk core.123 1100
touch -t ${old} core.123
printf '\\177ELF\\002\\001\\001\\000\\000\\000\\000\\000\\000\\000\\000\\000\\004\\000' > core.7
dd if=/dev/zero bs=1024 count=1100 >> core.7 2>/dev/null
touch -t ${old} core.7
mk loose.iso 1900
dd if=/dev/urandom of=dl/complete/copy.mkv bs=1024 count=2500 2>/dev/null
cp dl/complete/copy.mkv media/tv/copied.mkv
cp dl/complete/copy.mkv media/tv/other.mkv
printf x | dd of=media/tv/other.mkv bs=1 seek=1300000 conv=notrunc 2>/dev/null
mkdir out/real; mk out/real/keep.bin 10
ln -s "$H/out" media/link-out
`;

const machine = async (image: string | undefined) => {
  const folder = image ? '' : await mkdtemp(join(tmpdir(), 'labstead-space-'));
  if (folder) folders.push(folder);
  const name = `labstead-space-test-${process.pid}-${Math.random().toString(36).slice(2, 8)}`;
  const home = image ? '/t' : folder;
  if (image) await sh(['docker', 'run', '-d', '--rm', '--name', name, image, 'sleep', '300'], '');
  const command = image ? ['docker', 'exec', '-i', name, 'sh', '-s'] : ['sh', '-s'];
  const problem = await sh(command, `mkdir -p ${home}\n${make(home)}`);
  return {
    home,
    problem,
    shell: (text: string) => sh(command, text),
    async run(part: Parameters<typeof scriptFor>[0], values: Record<string, string | number> = {}) {
      const out = await sh(command, scriptFor(part, 'k3y', values));
      return out.split('\n').flatMap((line) => readLine(line, 'k3y') ?? []);
    },
    stop: () => (image ? sh(['docker', 'rm', '-f', name], '') : Promise.resolve('')),
  };
};
const pick = <R extends Row['row']>(rows: Row[], row: R) =>
  rows.filter((one) => one.row === row) as Extract<Row, { row: R }>[];

describe.concurrent.each([['this computer', undefined], ...Object.entries(images)])(
  'the script on %s',
  (_name, image) => {
    it('measures, proves and deletes', { timeout: 60_000 }, async () => {
      const { home, problem, run, shell, stop } = await machine(image);
      try {
        expect(problem).toBe('');
        const walk = { ROOT: home, LEAST: 1_000_000, MOST: home.split('/').length + 6, LIMIT: 60, SPLIT: '' };
        const rows = await run('walk', { ...walk, MOUNTS: `${home}/inner`, DONE: '' });
        const nodes = new Map(pick(rows, 'node').map((node) => [node.path, node]));
        const at = (path: string) => nodes.get(`${home}/${path}`);
        const KB = 1024;
        const near = (bytes: number | undefined, wanted: number) => {
          expect(bytes).toBeGreaterThanOrEqual(wanted * KB);
          expect(bytes).toBeLessThan((wanted + 120) * KB);
        };

        near(at("media/Movies/It's 50% [off] * (2001)")?.bytes, 2048);
        near(at('media/tv')?.bytes, 1100 + 1500 + 2500 + 2500);
        near(at('deep/1')?.bytes, 1300);
        expect([...nodes.keys()].filter((path) => path.startsWith('/etc') || path.includes('inner'))).toEqual([]);
        expect(at('deep/1/2/3/4/5/6/7/8/9')).toBeUndefined();
        expect(pick(rows, 'file').map((file) => file.path)).toContain(
          `${home}/media/Movies/It's 50% [off] * (2001)/a|b\ttab.mkv`,
        );
        expect(
          pick(rows, 'link')
            .map((link) => link.path)
            .sort(),
        ).toEqual([`${home}/dl/complete/linked.mkv`, `${home}/media/tv/linked.mkv`]);
        expect(new Set(pick(rows, 'link').map((link) => link.inode)).size).toBe(1);
        expect(pick(rows, 'end')).toEqual([{ row: 'end', state: '0' }]);

        const junk = (type: string) =>
          pick(rows, 'junk')
            .filter((one) => one.type === type)
            .map((one) => one.path.slice(home.length + 1))
            .sort();
        expect(junk('logs')).toEqual(['var/log/app/a.log.1', 'var/log/app/a.log.2.gz', 'var/log/app/b-20200101.gz']);
        expect(junk('packages')).toEqual(['var/cache/apt/archives']);
        expect(junk('maybe')).toEqual(['core.123', 'core.7']);

        const units = pick(rows, 'unit');
        const done = units.map((unit) => (unit.own ? `${unit.path}/.` : unit.path));
        const again = await run('walk', { ...walk, MOUNTS: '', DONE: done.slice(1).join('\n') });
        expect(pick(again, 'unit')).toEqual([units[0], { row: 'unit', own: false, path: `${home}/inner` }]);
        const late = await run('walk', { ...walk, MOUNTS: '', DONE: '', LIMIT: 0 });
        expect(pick(late, 'end')).toEqual([{ row: 'end', state: 'time' }]);
        expect(pick(late, 'unit')).toEqual([]);

        const copy = `${home}/dl/complete/copy.mkv`;
        const size = 2500 * KB;
        const proofs = await run('prove', {
          PAIRS: [
            `copy\t${size}\t${copy}\t${home}/media/tv/copied.mkv`,
            `copy\t${size}\t${copy}\t${home}/media/tv/other.mkv`,
            `core\t0\t${home}/core.123\t`,
            `core\t0\t${home}/core.7\t`,
          ].join('\n'),
        });
        expect(pick(proofs, 'proof').map((proof) => proof.yes)).toEqual([true, false, false, true]);

        const log = pick(rows, 'junk').find((one) => one.path.endsWith('a.log.1'))!;
        const line = (way: string, bytes: number, changed: number, path: string) =>
          `${way}\t${bytes}\t${changed / 1000}\t${path}`;
        const gone = await run('remove', {
          ROOT: home,
          PATHS: [
            line('file', 64 * KB, log.changed, log.path),
            line('file', 64 * KB, log.changed + 5000, `${home}/var/log/app/a.log.2.gz`),
            line('file', 10 * KB, 0, `${home}/media/link-out/real/keep.bin`),
            line('inside', 0, 0, `${home}/media/link-out`),
            line('file', 10 * KB, 0, `${home}/media/../out/real/keep.bin`),
            line('file', 1, 0, '/etc/hostname'),
            line('inside', 0, 0, `${home}/var/cache/apt/archives`),
            line('file', 1, 0, `${home}/nothing`),
          ].join('\n'),
        });
        expect(pick(gone, 'gone').map((one) => one.state)).toEqual([
          ...['done', 'changed', 'missing', 'refused', 'refused', 'refused', 'done', 'missing'],
        ]);
        expect(pick(gone, 'gone')[0]!.bytes).toBeGreaterThan(0);
        near(pick(gone, 'gone')[6]!.bytes, 1400);
        const left = await shell(`cd ${home}; ls var/log/app var/cache/apt/archives out/real; ls /etc/hostname`);
        expect(left.split('\n').filter(Boolean)).toEqual(
          expect.arrayContaining(['a.log.2.gz', 'lock', 'partial', 'keep.bin', '/etc/hostname']),
        );
        expect(left).not.toContain('a.log.1');
        expect(left).not.toContain('x_1.deb');

        const survey = await run('survey');
        expect(pick(survey, 'system')[0]!.time).toBeGreaterThan(1.7e12);
        for (const mount of pick(survey, 'mount')) expect(mount.total).toBeGreaterThanOrEqual(mount.used);
      } finally {
        await stop();
      }
    });
  },
);
