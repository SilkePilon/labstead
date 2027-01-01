export interface Mount {
  type: string;
  source: string;
  root: string;
  path: string;
  options: string[];
  total: number;
  used: number;
  free: number;
  disks: string[];
  asleep: 'yes' | 'no' | 'unknown';
  union: boolean;
}
export interface Remote {
  type: string;
  source: string;
  root: string;
  path: string;
}
export interface NodeRow {
  path: string;
  bytes: number;
  files: number;
  entries: number;
  changed: number;
}
export interface FileRow {
  path: string;
  bytes: number;
  size: number;
  changed: number;
  read: number;
}
export interface LinkRow {
  path: string;
  inode: string;
  links: number;
  bytes: number;
  changed: number;
}
export type JunkType = 'logs' | 'packages' | 'crashes' | 'maybe';
export interface JunkRow {
  path: string;
  type: JunkType;
  bytes: number;
  size: number;
  changed: number;
}
export type Row =
  | ({ row: 'node' } & NodeRow)
  | ({ row: 'file' } & FileRow)
  | ({ row: 'link' } & LinkRow)
  | ({ row: 'junk' } & JunkRow)
  | { row: 'unit'; path: string; own: boolean }
  | { row: 'cut'; path: string }
  | { row: 'took'; seconds: number; path: string }
  | { row: 'busy' }
  | { row: 'space'; total: number; used: number; free: number }
  | ({ row: 'mount' } & Mount)
  | ({ row: 'remote' } & Remote)
  | { row: 'system'; name: string; time: number }
  | { row: 'proof'; yes: boolean; path: string; read: number }
  | { row: 'gone'; state: 'done' | 'missing' | 'changed' | 'refused' | 'failed'; bytes: number; path: string }
  | { row: 'end'; state: string };

const whole = (text: string | undefined) => {
  const value = Number(text);
  return Number.isFinite(value) ? Math.max(0, value) : 0;
};
const time = (text: string | undefined) => whole(text) * 1000;
const plain = (text = '') =>
  text.replace(/\\([0-7]{3})/g, (_, code: string) => String.fromCharCode(Number.parseInt(code, 8)));

export const readLine = (line: string, token: string): Row | undefined => {
  if (!line.startsWith(`${token}\t`)) return undefined;
  const parts = line.split('\t');
  const last = (from: number) => parts.slice(from).join('\t');
  switch (parts[1]) {
    case 'node':
      return {
        row: 'node',
        bytes: whole(parts[2]),
        files: whole(parts[3]),
        entries: whole(parts[4]),
        changed: time(parts[5]),
        path: last(6),
      };
    case 'file':
      return {
        row: 'file',
        bytes: whole(parts[2]),
        size: whole(parts[3]),
        changed: time(parts[4]),
        read: time(parts[5]),
        path: last(6),
      };
    case 'link':
      return {
        row: 'link',
        inode: parts[2]!,
        links: whole(parts[3]),
        bytes: whole(parts[4]),
        changed: time(parts[5]),
        path: last(6),
      };
    case 'junk':
      return {
        row: 'junk',
        type: parts[2] as JunkType,
        bytes: whole(parts[3]),
        size: whole(parts[4]),
        changed: time(parts[5]),
        path: last(6),
      };
    case 'unit':
    case 'own':
      return { row: 'unit', own: parts[1] === 'own', path: last(3) };
    case 'cut':
      return { row: 'cut', path: last(3) };
    case 'took':
      return { row: 'took', seconds: whole(parts[2]), path: last(3) };
    case 'space':
      return { row: 'space', total: whole(parts[2]), used: whole(parts[3]), free: whole(parts[4]) };
    case 'busy':
      return { row: 'busy' };
    case 'mount':
    case 'union':
      return {
        row: 'mount',
        union: parts[1] === 'union',
        type: parts[2]!,
        source: plain(parts[3]),
        root: plain(parts[4]),
        path: plain(parts[5]),
        options: (parts[6] ?? '').split(','),
        total: whole(parts[7]),
        used: whole(parts[8]),
        free: whole(parts[9]),
        disks: (parts[10] ?? '').split(' ').filter(Boolean),
        asleep: parts[11] === 'yes' || parts[11] === 'no' ? parts[11] : 'unknown',
      };
    case 'remote':
      return { row: 'remote', type: parts[2]!, source: plain(parts[3]), root: plain(parts[4]), path: plain(parts[5]) };
    case 'system':
      return { row: 'system', name: parts[2]!, time: time(parts[3]) };
    case 'proof':
      return { row: 'proof', yes: parts[2] === 'yes', path: parts[3]!, read: time(parts[4]) };
    case 'gone':
      return { row: 'gone', state: parts[2] as 'done', bytes: whole(parts[3]), path: last(4) };
    case 'end':
      return { row: 'end', state: parts[2] ?? '' };
    default:
      return undefined;
  }
};
