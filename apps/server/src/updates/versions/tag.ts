import { builds, movers, previews, runtimes, systems } from './words.ts';

export interface Extra {
  kind: 'system' | 'runtime' | 'build' | 'other';
  word: string;
  numbers: number[];
}
export interface Preview {
  label: string;
  numbers: number[];
}
export interface Version {
  kind: 'version';
  tag: string;
  lead: string;
  numbers: number[];
  padded: boolean;
  date: boolean;
  preview?: Preview;
  extras: Extra[];
  shape: string;
}
export interface Moving {
  kind: 'moving';
  tag: string;
}
export interface Commit {
  kind: 'commit';
  tag: string;
  shape: string;
}
export type Tag = Version | Moving | Commit;

type Piece =
  | { is: 'number'; lead: string; numbers: number[]; padded: boolean; preview?: Preview; rest?: string }
  | { is: 'date'; numbers: number[] }
  | { is: 'word'; word: string }
  | { is: 'extra'; word: string; numbers: number[] }
  | { is: 'hash' };

const numbersOf = (text: string) => text.split('.').map(Number);
const stamp = /^(\d{4})-(\d\d)-(\d\d)(?:t(\d\d)[-:]?(\d\d)[-:]?(\d\d)z?)?(?=$|[-_.])/;
const compact = /^20\d\d(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])(\d{4,6})?$/;
const isHash = (text: string) => /^g?[0-9a-f]{7,64}$/.test(text) && /[a-f]/.test(text) && /\d/.test(text);

const pieceOf = (text: string): Piece => {
  if (compact.test(text)) {
    const parts = /^(\d{4})(\d\d)(\d\d)(\d*)$/.exec(text)!;
    return { is: 'date', numbers: [...parts.slice(1, 4).map(Number), ...(parts[4] ? [Number(parts[4])] : [])] };
  }
  if (isHash(text)) return { is: 'hash' };
  const plain = /^(v?)(\d+(?:\.\d+)*)$/.exec(text);
  if (plain) return { is: 'number', lead: plain[1]!, numbers: numbersOf(plain[2]!), padded: /\.0\d/.test(plain[2]!) };
  const early = /^(v?)(\d+(?:\.\d+)*)\.?([a-z]+)\.?(\d+(?:\.\d+)*)?$/.exec(text);
  if (early && previews.has(early[3]!)) {
    const preview = { label: early[3]!, numbers: early[4] ? numbersOf(early[4]) : [] };
    return { is: 'number', lead: early[1]!, numbers: numbersOf(early[2]!), padded: /\.0\d/.test(early[2]!), preview };
  }
  const glued = /^(v?)(\d+(?:\.\d+)+)\.?([a-z][a-z0-9.]*)$/.exec(text);
  if (glued)
    return {
      is: 'number',
      lead: glued[1]!,
      numbers: numbersOf(glued[2]!),
      padded: /\.0\d/.test(glued[2]!),
      rest: glued[3]!,
    };
  const extra = /^([a-z]+(?:\d+[a-z]+)*)[.]?v?(\d+(?:\.\d+)*)$/.exec(text);
  if (extra) return { is: 'extra', word: extra[1]!, numbers: numbersOf(extra[2]!) };
  return { is: 'word', word: text };
};

const piecesOf = (tag: string) => {
  const pieces: Piece[] = [];
  let rest = tag.toLowerCase().replace(/^release\.(?=\d{4}-)/, 'release-');
  while (rest) {
    const date = stamp.exec(rest);
    const cut = date ? date[0].length : rest.search(/[-_+]/);
    const end = cut < 0 ? rest.length : cut;
    if (date) pieces.push({ is: 'date', numbers: date.slice(1).filter(Boolean).map(Number) });
    else if (end > 0) {
      const piece = pieceOf(rest.slice(0, end));
      pieces.push(piece);
      if (piece.is === 'number' && piece.rest) pieces.push(pieceOf(piece.rest));
    }
    rest = rest.slice(end + 1);
  }
  return pieces;
};

const extraKind = (word: string): Extra['kind'] =>
  systems.has(word) ? 'system' : runtimes.has(word) ? 'runtime' : builds.has(word) ? 'build' : 'other';

export const parseTag = (tag: string): Tag => {
  const pieces = piecesOf(tag);
  const main = pieces.findIndex(
    (piece) => piece.is === 'number' && !(piece.numbers.length === 1 && piece.numbers[0]! > 1e7),
  );
  const at = main < 0 ? pieces.findIndex((piece) => piece.is === 'date') : main;
  const head = pieces[at];
  const words = pieces.flatMap((piece) => (piece.is === 'word' ? [piece.word] : []));
  const mover = words.some((word) => movers.has(word));
  if (!head || (head.is !== 'number' && head.is !== 'date')) {
    const hash = pieces.some((piece) => piece.is === 'hash');
    if (!hash) return { kind: 'moving', tag };
    return { kind: 'commit', tag, shape: pieces.map((piece) => (piece.is === 'word' ? piece.word : '%')).join('-') };
  }
  if (head.is === 'number' && head.numbers.length === 1 && head.numbers[0]! < 1e4 && words.includes('latest'))
    return { kind: 'moving', tag };

  const extras: Extra[] = [];
  const shape: string[] = [];
  let preview = head.is === 'number' ? head.preview : undefined;
  let lead = head.is === 'number' ? head.lead : '';
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]!;
    if (i === at) shape.push('!');
    else if (piece.is === 'hash') shape.push('%');
    else if (piece.is === 'date' || piece.is === 'number') {
      const before = pieces[i - 1];
      const system = before?.is === 'word' && systems.has(before.word);
      const other = piece.is === 'number' && piece.numbers.length > 1;
      if (piece.is === 'number') preview ??= piece.preview;
      extras.push({ kind: system ? 'system' : other ? 'other' : 'build', word: '', numbers: piece.numbers });
      shape.push(piece.is === 'date' ? '@' : '#');
    } else if (i > at && previews.has(piece.word)) {
      const following = pieces[i + 1];
      const own = piece.is === 'extra' ? piece.numbers : undefined;
      if (!own && following?.is === 'number' && following.numbers[0]! < 1e4) i++;
      preview ??= { label: piece.word, numbers: own ?? (following?.is === 'number' ? following.numbers : []) };
    } else if (piece.is === 'extra') {
      extras.push({ kind: extraKind(piece.word), word: piece.word, numbers: piece.numbers });
      shape.push(extraKind(piece.word) === 'runtime' ? piece.word + piece.numbers.join('.') : `${piece.word}#`);
    } else if (i < at && (piece.word === 'version' || piece.word === 'release' || piece.word === 'v'))
      lead = piece.word + lead;
    else shape.push(piece.word);
  }
  if (
    mover &&
    head.is === 'number' &&
    head.numbers.length === 1 &&
    head.numbers[0]! < 1e4 &&
    !preview &&
    pieces.length === 2 &&
    at === 1
  )
    return { kind: 'moving', tag };
  return {
    kind: 'version',
    tag,
    lead,
    numbers: head.numbers,
    padded: head.is === 'number' && head.padded,
    date: head.is === 'date',
    ...(preview && { preview }),
    extras,
    shape: shape.join('-'),
  };
};

export const compareNumbers = (a: readonly number[], b: readonly number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const difference = (a[i] ?? 0) - (b[i] ?? 0);
    if (difference) return difference;
  }
  return 0;
};

const ranks = ['a', 'alpha', 'b', 'beta', 'm', 'milestone', 'ea', 'pre', 'preview', 'prerelease', 'c', 'cr', 'rc'];
const comparePreviews = (a?: Preview, b?: Preview) => {
  if (!a || !b) return (a ? 0 : 1) - (b ? 0 : 1);
  return ranks.indexOf(a.label) - ranks.indexOf(b.label) || compareNumbers(a.numbers, b.numbers);
};
const compareExtras = (a: Version, b: Version, kinds: Extra['kind'][]) => {
  for (let i = 0; i < a.extras.length; i++) {
    const one = a.extras[i]!;
    const other = b.extras[i];
    if (!other || !kinds.includes(one.kind)) continue;
    const difference = compareNumbers(one.numbers, other.numbers);
    if (difference) return difference;
  }
  return 0;
};

export const compareCore = (a: Version, b: Version) =>
  compareNumbers(a.numbers, b.numbers) || comparePreviews(a.preview, b.preview);
export const compareVersions = (a: Version, b: Version) =>
  compareCore(a, b) || compareExtras(a, b, ['other']) || compareExtras(a, b, ['build']);
export const compareParts = (a: Version, b: Version) => compareExtras(a, b, ['other']);
export const compareSystems = (a: Version, b: Version) => compareExtras(a, b, ['system']);
