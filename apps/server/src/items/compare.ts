import { isUsualName, type Mark } from './marks.ts';

export type Verdict = 'same' | 'different' | 'unknown';
export interface Side {
  plugin: string;
  name: string;
  marks: Mark[];
  present: boolean;
}

const namesOf = ({ name, marks }: Side) => [name, ...(marks.find(({ field }) => field === 'hostnames')?.values ?? [])];
const isNamedAlike = (a: Side, b: Side) => namesOf(a).some((name) => name !== '' && namesOf(b).includes(name));

export function compare(a: Side, b: Side, shared: (key: string) => boolean): Verdict {
  const count = { sureYes: 0, sureNo: 0, likelyYes: 0, likelyNo: 0 };
  let weak = true;
  for (const mark of a.marks) {
    const other = b.marks.find(({ field }) => field === mark.field);
    if (!other || (mark.moves && !(a.present && b.present))) continue;
    const usable = (value: string) => !shared(`${mark.field}=${value}`);
    const common = mark.values.filter((value) => other.values.includes(value));
    const matches = common.filter(usable);
    if (matches.length > 0) {
      count[mark.sure ? 'sureYes' : 'likelyYes']++;
      if (mark.moves ? isNamedAlike(a, b) : !matches.every(isUsualName)) weak = false;
    } else if (common.length === 0 && !mark.moves) count[mark.sure ? 'sureNo' : 'likelyNo']++;
  }
  const { sureYes, sureNo, likelyYes, likelyNo } = count;
  const twoPlugins = a.plugin !== b.plugin;
  if (sureYes > 0) {
    if (sureNo === 0) return twoPlugins || likelyNo === 0 ? 'same' : 'different';
    if (sureYes > sureNo) return 'same';
    return sureYes === sureNo && likelyYes > likelyNo && twoPlugins ? 'same' : 'different';
  }
  if (sureNo > 0) return likelyYes >= 2 && sureNo === 1 && twoPlugins ? 'same' : 'different';
  if (likelyYes >= 2) return 'same';
  return likelyYes === 1 && likelyNo === 0 && twoPlugins && !weak ? 'same' : 'unknown';
}
