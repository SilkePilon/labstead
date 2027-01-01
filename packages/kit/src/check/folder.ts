import { readdir, readFile, stat } from 'node:fs/promises';
import { basename, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';
import type { Problem } from '@labstead/sdk/check';
import type { BuiltFolder } from '../build/index.ts';
import { Redactor } from '../test/redact.ts';
import { linksOf } from './links.ts';

const KB = 1024;
const WARN_SIZE = 150 * KB;
const MOST_SIZE = 600 * KB;

const list = (path: string) => readdir(path, { recursive: true }).catch(() => []);

function checkReadme(readme: string | undefined): Problem[] {
  const where = 'README.md';
  if (readme === undefined)
    return [
      {
        level: 'error',
        where,
        text: 'There is no README.md',
        fix: 'Say what the plugin shows, what it may change and how to connect it',
      },
    ];
  const problems: Problem[] = [];
  if (!readme.startsWith('# ')) problems.push({ level: 'error', where, text: 'The first line is not a title' });
  if (readme.trim().split('\n').length < 3)
    problems.push({ level: 'error', where, text: 'The README is almost empty' });
  if (/[—–]/.test(readme))
    problems.push({ level: 'error', where, text: 'The text has a long dash', fix: 'Use a comma or a full stop' });
  return problems;
}

function checkSize(code: string): Problem[] {
  const text = `The bundle is ${Math.round(code.length / KB)} KB, ${Math.round(gzipSync(code).length / KB)} KB compressed`;
  if (code.length > MOST_SIZE) return [{ level: 'error', where: 'size', text, fix: `Stay below ${MOST_SIZE / KB} KB` }];
  if (code.length > WARN_SIZE) return [{ level: 'warn', where: 'size', text, fix: 'Look for a large package' }];
  return [];
}

const matches = (rule: string, host: string) =>
  rule.startsWith('*.')
    ? host.endsWith(rule.slice(1))
    : rule === host || rule.replace(/:\d+$/, '') === host.replace(/:\d+$/, '');

function checkHosts(built: BuiltFolder, sources: string): Problem[] {
  const reach = built.plugin.reach ?? [];
  const code = linksOf(built.plugin).reduce((text, [, url]) => text.replaceAll(url, ''), sources);
  const fetched = [
    ...sources.matchAll(/\b(?:lab\.\w+(?:<[^(]*>)?|lab\.ssh\.\w+)\(\s*[`'"]https?:\/\/([a-z0-9.:-]+)/gi),
  ].map(([, host]) => host!);
  const used = [...code.matchAll(/https?:\/\/([a-z0-9.:-]+)/gi)].map(([, host]) => host!);
  const closed = [...new Set(fetched)].filter((host) => !reach.some((rule) => matches(rule, host)));
  const idle = reach.filter((rule) => !rule.includes('{') && !used.some((host) => matches(rule, host)));
  return [
    ...closed.map(
      (host): Problem => ({
        level: 'error',
        where: 'reach',
        text: `The code asks ${host}, which is not allowed`,
        fix: 'Add it to reach',
      }),
    ),
    ...idle.map(
      (host): Problem => ({
        level: 'warn',
        where: `reach.${host}`,
        text: 'The code never names this host',
        fix: 'Leave it out when it is not needed',
      }),
    ),
  ];
}

async function checkFixtures(folder: string, files: string[]): Promise<Problem[]> {
  const fixtures = files.filter((file) => /fixtures\/.*\.json$/.test(file));
  const checks = fixtures.map(async (file): Promise<Problem[]> => {
    const text = await readFile(join(folder, file), 'utf8');
    const redactor = new Redactor();
    const line = text.split('\n').findIndex((one) => redactor.text(one) !== one);
    if (line < 0) return [];
    return [
      {
        level: 'warn',
        where: `${file}:${line + 1}`,
        text: 'This looks like a real address, name or key',
        fix: 'Use 192.0.2.x, example.com or 02:00:00:...',
      },
    ];
  });
  return (await Promise.all(checks)).flat();
}

export async function checkFolder(built: BuiltFolder, path: string): Promise<Problem[]> {
  const { manifest, code, readme } = built;
  if (!(await stat(path)).isDirectory()) return checkSize(code);
  const files = (await list(path)).map(String);
  const scripts = built.files.filter((file) => /\.[cm]?[jt]s$/.test(file));
  const own = scripts.filter((file) => !relative(path, file).startsWith('..'));
  const sources = (await Promise.all(scripts.map((file) => readFile(file, 'utf8')))).join('\n');
  const problems = [
    ...checkReadme(readme),
    ...checkSize(code),
    ...checkHosts(built, sources),
    ...(await checkFixtures(path, files)),
  ];
  if (basename(path) !== manifest.id) {
    problems.push({
      level: 'error',
      where: 'id',
      text: `The folder is "${basename(path)}", the id is "${manifest.id}"`,
      fix: 'Use the same name',
    });
  }
  if (own.length > 0 && !files.some((file) => /\.test\.ts$/.test(file))) {
    problems.push({
      level: 'error',
      where: 'test',
      text: 'There are no tests',
      fix: 'Record answers with try --record and write test/plugin.test.ts',
    });
  }
  return problems;
}
