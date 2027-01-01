import { line } from './lib/print.ts';
import { run } from './lib/run.ts';

const titles: [string, string][] = [
  ['feat', 'New'],
  ['fix', 'Fixed'],
  ['refactor', 'Changed'],
];
const git = async (...args: string[]) => (await run('git', args)).trim();

const tag = process.argv[2] ?? 'HEAD';
const before = await git('describe', '--tags', '--abbrev=0', '--match', 'v*', `${tag}^`).catch(() => '');
const log = await git('log', '--no-merges', '--format=%h %s', before ? `${before}..${tag}` : tag);

const commits = log.split('\n').flatMap((text) => {
  const found = /^(\w+) (\w+)(?:\(([^)]+)\))?(!)?: (.+)$/.exec(text);
  if (!found) return [];
  const [, id = '', type = '', scope = '', breaking, message = ''] = found;
  return [{ type, breaking: Boolean(breaking), text: `- ${scope ? `**${scope}**: ` : ''}${message} (${id})` }];
});
const sections = [
  { title: 'Needs a change from you', list: commits.filter((commit) => commit.breaking) },
  ...titles.map(([type, title]) => ({ title, list: commits.filter((one) => one.type === type && !one.breaking) })),
].filter(({ list }) => list.length > 0);

line(sections.map(({ title, list }) => `## ${title}\n\n${list.map(({ text }) => text).join('\n')}`).join('\n\n'));
if (before) line(`\nAll changes: https://github.com/SilkePilon/labstead/compare/${before}...${tag}`);
