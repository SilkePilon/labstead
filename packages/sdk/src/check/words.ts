import type { Report } from './problem.ts';

const reader = /\b(you|your|yours|me|my|mine|I|I'm|we|our|us|please|simply|just)\b/;
const readerAnyCase = /\b(you|your|yours|please|simply)\b/i;
const quoted = /\*[^*]*\*/g;
const placeholder = /\{[^}]*\}/g;

interface Limits {
  max: number;
  ends?: 'none' | 'sentence' | 'running';
  starts?: boolean;
}

function checkEnd(report: Report, where: string, text: string, ends: Limits['ends']): void {
  if (ends === 'running' && !text.endsWith('…'))
    report.error(where, `"${text}" says that something runs`, 'End it with …');
  if (ends === 'sentence' && !/[.?]$/.test(text))
    report.error(where, `"${text}" is a sentence`, 'End it with a full stop');
  if (ends === 'none' && /[.!…:;,]$/.test(text))
    report.error(where, `"${text}" is a label`, 'Leave out the last character');
}

export function checkWords(report: Report, where: string, text: string | undefined, limits: Limits): void {
  const { max, ends = 'none', starts = true } = limits;
  if (typeof text !== 'string' || text.trim() === '') {
    report.error(where, 'The text is missing');
    return;
  }
  if (text !== text.trim()) report.error(where, `"${text}" has spaces around it`);
  const plain = text.replace(quoted, '').replace(placeholder, '');
  const length = text.replaceAll('*', '').length;
  if (length > max) report.error(where, `"${text}" has ${length} characters`, `Use at most ${max}`);
  if (/[–—]/.test(text)) report.error(where, `"${text}" has a dash`, 'Use a comma, a full stop or two fields');
  if (/!/.test(plain)) report.error(where, `"${text}" has an exclamation mark`);
  const found = plain.match(reader) ?? plain.match(readerAnyCase);
  if (found) report.error(where, `"${text}" says "${found[0]}"`, 'Name the thing instead of speaking to the reader');
  if (starts && /^[a-z][a-z]/.test(text) && !/^[a-z]+[A-Z]/.test(text)) {
    report.error(where, `"${text}" starts with a small letter`, 'Use sentence case');
  }
  const words = plain.split(/\s+/).filter((word) => /^[A-Za-z]{2,}$/.test(word));
  if (ends !== 'sentence' && words.length > 3 && words.every((word) => /^[A-Z][a-z]/.test(word))) {
    report.warn(where, `"${text}" has a capital on every word`, 'Use sentence case, except for names');
  }
  checkEnd(report, where, text, ends);
}

export function checkMarks(report: Report, where: string, text: string): void {
  if ((text.match(/\*/g)?.length ?? 0) % 2 === 1)
    report.error(where, `"${text}" has an open *`, 'Put names of buttons and pages between two asterisks');
}
