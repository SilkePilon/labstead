export interface Package {
  name: string;
  installed?: string;
  available: string;
  security?: boolean;
  size?: number;
}
export interface Pending {
  packages: Package[];
  held?: string[];
  download?: number;
  fixes?: number;
  severity?: 'low' | 'medium' | 'high' | 'critical';
  reboot?: boolean;
  installed?: string;
  available?: string;
  notes?: string;
  link?: string;
  problem?: string;
  unreachable?: boolean;
}
export interface Progress {
  step?: string;
  done?: number;
  error?: string;
}
export type ReadLine = (line: string) => Progress | undefined;
export interface Driver {
  id: string;
  name: string;
  type: 'packages' | 'firmware' | 'platform';
  find: string;
  stamp?: string;
  list: string;
  read(text: string): Pending;
  install?: string;
  command?: string;
  undo?: string;
  onlySecurity?: boolean;
  locks?: string[];
  busy?: string[];
  progress?(): ReadLine;
  words?(line: string): string | undefined;
  docs: string;
}

export const rowsOf = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');

export const part = (text: string, name: string): string => {
  const at = text.indexOf(`\n=${name}\n`);
  if (at < 0) return '';
  const rest = text.slice(at + name.length + 3);
  const end = rest.search(/^=[a-z]+$/m);
  return end < 0 ? rest : rest.slice(0, end);
};

export const counted = (line: string, verbs: RegExp): Progress | undefined => {
  const [, at, of, what] = /^\s*[[(]\s*(\d+)\/(\d+)[\])]\s+(.*)$/.exec(line) ?? [];
  return at && of && verbs.test(what!) ? { done: (Number(at) / Number(of)) * 100 } : undefined;
};
