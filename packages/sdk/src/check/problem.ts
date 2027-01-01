export interface Problem {
  level: 'error' | 'warn';
  where: string;
  text: string;
  fix?: string;
}

export class Report {
  readonly problems: Problem[] = [];

  error(where: string, text: string, fix?: string): void {
    this.problems.push({ level: 'error', where, text, ...(fix === undefined ? {} : { fix }) });
  }
  warn(where: string, text: string, fix?: string): void {
    this.problems.push({ level: 'warn', where, text, ...(fix === undefined ? {} : { fix }) });
  }
}

export const isFunction = (value: unknown): boolean =>
  typeof value === 'function' || (typeof value === 'object' && value !== null && '$function' in value);

export const either = (ids: Iterable<string>) => {
  const list = [...ids];
  return list.length === 0 ? 'There are none' : `Use ${list.length > 1 ? 'one of ' : ''}${list.join(', ')}`;
};
