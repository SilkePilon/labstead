export type Topic = 'breaking' | 'security' | 'upgrade' | 'feature' | 'fix' | 'other' | 'skip';
export interface Line {
  topic: Topic;
  text: string;
  raw: string;
  item: boolean;
}

const topics: [Topic, RegExp][] = [
  [
    'skip',
    /new contributors|contributors|acknowledge?ments?|full changelog|thanks|sponsor|checksum|assets|install(ing|ation)|download|documentation|translat|dependenc|maintenance|\bci\b|development|internal|code quality|all app changes|tests?\b|chores?\b|frontend development|supported devices|device detections|post-release known issues|ranting/i,
  ],
  ['breaking', /breaking|backward.?incompatible|incompatible change|action required|migration required/i],
  ['security', /security|\bcve|vulnerab/i],
  ['upgrade', /upgrad|migrat|important|before you|notice|^notes?$|removed|removals?|deprecat|configuration change/i],
  ['feature', /feature|enhancement|new\b|added|highlight|improve|what'?s new|notable|performance/i],
  ['fix', /fix|bug|stability|resilience|patch/i],
];
const topicOf = (heading: string): Topic => topics.find(([, test]) => test.test(heading))?.[0] ?? 'other';

const noise =
  /^(bump|update|upgrade|build\(deps|chore|ci|docs?|test|refactor|style|build)\b[^a-z]*(\(|:|\b.*\b(from|to) v?\d)|^(chore|ci|docs?|tests?|refactor|style|build)(\(.*?\))?!?:|dependabot|renovate|\btranslations?\b|weblate|crowdin|made their first contribution|full changelog|\(dependency\)|^(updated? )?(translations?|dependencies)$|^(release|version) v?[\d.]+$|^prepare release/i;
const breakingCommit = /^\w+(\([^)]*\))?!:/;
const commit = /^(feat|fix|perf|revert|chore|refactor|build|ci|docs|style|test)(\([^)]*\))?!?:\s*/i;

const plainly = (text: string) => text.replace(/\\([_*<>[\]#`~|.!()-])/g, '$1');
const pointer =
  /^(important: ?)?(for (more|further|the full|a full|additional)\b|see\b|read\b|please (read|refer|see|check|note that these)|refer to|more (info|details)|you can (read|find)|check out)/i;
const scoped = /^[\w/,. -]{1,40}: (bump|update (dependency|module)|upgrade .* to v?\d)|^(website|docs?)\b[^:]{0,20}:/i;

const clean = (text: string) => {
  const bare = plainly(text)
    .replace(/\s*\((?=[^()]*(\[?@[\w-]|\[?#\d| docs\]))[^()]*\)/g, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[\[?([^\]]*)\]?\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/(,\s*)?\bby @[\w[\]-]+.*$/i, '')
    .replace(/\bin https?:\/\/\S+/g, '')
    .replace(/\s*https?:\/\/\S+/g, '')
    .replace(/\s*[[(][^[\]()]*(#\d+|@[\w-]+|GHSA-[\w-]+|\bdocs\b|\b[0-9a-f]{7,40}\b)[^[\]()]*[\])]/g, '')
    .replace(/\s*\(\s*\)|\s*\[\s*\]/g, '')
    .replace(/\s*(,\s*)?#\d+\b/g, '')
    .replace(/[*_]{2,}|(?<!\w)[*_](?=\S)|(?<=\S)[*_](?!\w)/g, '')
    .replace(/:[a-z_]+:/g, '')
    .replace(/\p{Extended_Pictographic}\uFE0F?|\u200d/gu, '')
    .replace(/^[a-f0-9]{7,40}\s+/, '')
    .replace(/[\s,(-]*(@[\w-]+(\[bot\]?)?[\s,)]*)+$/g, '')
    .trim();
  const words = bare
    .replace(commit, '')
    .replace(/^\[([^\]]+)\]\s*/, '$1: ')
    .replace(/^\W*([-:–,]\s*)+/, '')
    .replace(/\s+/g, ' ')
    .replace(/[\s:;,(-]+$/, '')
    .trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const longestRow = 1500;
const longest = 150;
export const cut = (text: string) => {
  const sentence = /^(.{25,150}?[.!?])\s+(?=[A-Z`])/.exec(text)?.[1] ?? text;
  if (sentence.length <= longest) return sentence;
  const short = sentence.slice(0, longest);
  return `${short.slice(0, short.lastIndexOf(' ')).replace(/[\s,;:(-]+$/, '')}…`;
};

const isNone = (text: string) => /^(none|no breaking changes|n\/a|nothing)\b/i.test(text);

export const parseNotes = (body: string): Line[] => {
  const lines: Line[] = [];
  const text = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?(```|$)/g, '')
    .replace(/\r/g, '');
  let topic: Topic = 'other';
  let outer: { depth: number; topic: Topic } = { depth: 9, topic: 'other' };
  let titled = false;
  let paragraphs = 0;
  let listed = false;
  for (const whole of text.split('\n')) {
    const row = whole.slice(0, longestRow);
    const heading = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(row);
    const bold = heading ? undefined : /^\s{0,3}(?:\*\*|__)([^*_]{3,60}?):?(?:\*\*|__):?\s*$/.exec(row);
    if (heading || bold) {
      const depth = heading ? heading[1]!.length : 7;
      const found = topicOf((heading?.[2] ?? bold![1]!).replace(/[*_`]/g, ''));
      const inherits =
        depth > outer.depth &&
        ((outer.topic === 'breaking' && found !== 'breaking') || (outer.topic === 'skip' && found === 'other'));
      topic = inherits ? outer.topic : found;
      if (!inherits) outer = { depth, topic };
      titled = false;
      paragraphs = 0;
      if (outer.topic === 'breaking' && depth > outer.depth) {
        const title = clean(heading?.[2] ?? bold![1]!);
        titled = true;
        if (title && !isNone(title)) lines.push({ topic: 'breaking', text: title, raw: plainly(row), item: true });
      }
      continue;
    }
    const item = /^(\s*)(?:[-*+•]|\d+[.)])\s+(.*)$/.exec(row);
    if (!row.trim()) continue;
    if (item ? item[1]!.length > 3 : /^\s*(\||---|===|>|\[[^\]]+\]:)/.test(row) || (listed && /^\s/.test(row)))
      continue;
    listed = Boolean(item);
    if (!item && topic === 'breaking' && (titled || paragraphs++ > 1)) continue;
    const raw = plainly(item?.[2] ?? row).trim();
    const marked = breakingCommit.test(raw) || /^\W*breaking( changes?)?\W/i.test(raw);
    if (noise.test(raw) && !marked) continue;
    const said = clean(raw.replace(/^\W*breaking( changes?)?\W+\s*/i, ''));
    if (said.length < 8 || pointer.test(said) || (scoped.test(said) && !marked) || !/[a-z]{3}/i.test(said)) continue;
    const own: Topic = marked
      ? 'breaking'
      : topic === 'other' && /^(fix|fixed|fixes)\b|^fix(\(.*?\))?:/i.test(raw)
        ? 'fix'
        : topic;
    if (own === 'breaking' && isNone(said)) continue;
    if (
      !item &&
      (own === 'other' || own === 'skip' || own === 'feature' || own === 'fix') &&
      /forum|discuss|join|discord|thank|excited|pleased|welcome|sponsor/i.test(said)
    )
      continue;
    lines.push({ topic: own, text: said, raw, item: Boolean(item) });
  }
  return lines;
};

const order: Topic[] = ['breaking', 'security', 'upgrade', 'feature', 'fix', 'other'];
const prefix: Partial<Record<Topic, string>> = { breaking: 'Breaking', security: 'Security' };
const room: Partial<Record<Topic, number>> = { breaking: 5, security: 3, upgrade: 2, feature: 4, fix: 4, other: 3 };

export const shorten = (lines: readonly Line[], most = 8) => {
  const seen = new Set<string>();
  const texts: string[] = [];
  for (const topic of order) {
    let left = room[topic]!;
    const own = lines.filter((line) => line.topic === topic);
    const items = own.filter((line) => line.item);
    for (const line of items.length && topic !== 'upgrade' ? items : own) {
      if (!left || texts.length >= most) continue;
      const short = cut(line.text);
      const key = short.toLowerCase().replace(/\W+/g, ' ');
      if (seen.has(key)) continue;
      seen.add(key);
      left--;
      texts.push(prefix[topic] && !/^(breaking|security)/i.test(short) ? `${prefix[topic]}: ${short}` : short);
    }
  }
  return texts;
};
