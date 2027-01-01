import type { FieldInfo, FieldType } from '../fields.ts';
import { either, type Report } from './problem.ts';
import { checkWords } from './words.ts';

const types: ReadonlySet<FieldType> = new Set<FieldType>([
  'text',
  'number',
  'count',
  'percent',
  'bytes',
  'rate',
  'duration',
  'temperature',
  'power',
  'energy',
  'money',
  'time',
  'flag',
  'state',
  'choice',
  'choices',
  'link',
  'address',
  'logo',
  'version',
  'secret',
  'ref',
  'texts',
  'addresses',
  'refs',
  'rows',
  'points',
]);
const tones = new Set(['ok', 'off', 'busy', 'look', 'bad']);
const numbers: ReadonlySet<FieldType> = new Set<FieldType>([
  'number',
  'count',
  'percent',
  'bytes',
  'rate',
  'duration',
  'temperature',
  'power',
  'energy',
  'money',
]);
export const reserved = new Set(['id', 'name', 'link', 'logo', 'app', 'machine', 'kind', 'from', 'seen']);

function checkField(
  report: Report,
  where: string,
  field: FieldInfo,
  all: Record<string, FieldInfo>,
  kinds: Iterable<string>,
): void {
  if (!types.has(field.type)) {
    report.error(where, `There is no field type "${field.type}"`, either(types));
    return;
  }
  if (field.label !== undefined) checkWords(report, `${where}.label`, field.label, { max: 32, starts: false });
  if (field.history && !numbers.has(field.type))
    report.error(where, `History only works for numbers, not for ${field.type}`);
  if (field.of !== undefined && !(field.of in all))
    report.error(where, `"${field.of}" in "of" is not a field`, either(Object.keys(all)));
  if (field.type === 'state') {
    const states = Object.entries(field.states ?? {});
    if (states.length === 0) report.error(where, 'The state has no values');
    for (const [id, { label, tone }] of states) {
      checkWords(report, `${where}.${id}`, label, { max: 24 });
      if (!tones.has(tone)) report.error(`${where}.${id}`, `There is no tone "${tone}"`, either(tones));
    }
  }
  if ((field.type === 'choice' || field.type === 'choices') && Object.keys(field.choices ?? {}).length < 1) {
    report.error(where, 'There is nothing to choose');
  }
  if (field.type === 'ref' || field.type === 'refs') {
    const known = new Set(kinds);
    if (!field.kind || !known.has(field.kind))
      report.error(where, `There is no kind "${field.kind}"`, 'Use the id of a shared kind or of a kind in provides');
  }
  if (field.type === 'rows') checkFields(report, where, field.fields ?? {}, kinds);
}

export function checkFields(
  report: Report,
  where: string,
  fields: Record<string, FieldInfo>,
  kinds: Iterable<string>,
  own = false,
): void {
  for (const [key, field] of Object.entries(fields)) {
    if (!/^[a-z][A-Za-z0-9]*$/.test(key)) report.error(`${where}.${key}`, 'A field is one word in camelCase');
    if (own && reserved.has(key))
      report.error(`${where}.${key}`, `Every item already has "${key}"`, 'Use another word');
    checkField(report, `${where}.${key}`, field, fields, kinds);
  }
}
