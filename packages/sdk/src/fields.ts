export type Tone = 'ok' | 'off' | 'busy' | 'look' | 'bad';

export type FieldType =
  | 'text'
  | 'number'
  | 'count'
  | 'percent'
  | 'bytes'
  | 'rate'
  | 'duration'
  | 'temperature'
  | 'power'
  | 'energy'
  | 'money'
  | 'time'
  | 'flag'
  | 'state'
  | 'choice'
  | 'choices'
  | 'link'
  | 'address'
  | 'logo'
  | 'version'
  | 'secret'
  | 'ref'
  | 'texts'
  | 'addresses'
  | 'refs'
  | 'rows'
  | 'points';

export interface FieldInfo {
  type: FieldType;
  label?: string;
  what?: string;
  unit?: string;
  optional?: boolean;
  history?: boolean;
  counter?: boolean;
  of?: string;
  hidden?: boolean;
  states?: Record<string, StateInfo>;
  choices?: Record<string, string>;
  kind?: string;
  fields?: Record<string, FieldInfo>;
  better?: 'high' | 'low';
  wins?: 'first' | 'last';
  min?: number;
  max?: number;
  step?: number;
  default?: string | number | boolean;
  example?: string;
}
export interface StateInfo {
  label: string;
  tone: Tone;
}

export type Field<Value, Options = FieldInfo, Type extends FieldType = FieldType> = FieldInfo & {
  type: Type;
  readonly _value?: Value;
  readonly _options?: Options;
};
export type Fields = Record<string, Field<unknown, unknown>>;

type Common = Omit<FieldInfo, 'type' | 'states' | 'choices' | 'kind' | 'fields'>;
type IsOptional<F> = F extends Field<unknown, infer O> ? (O extends { optional: true } ? true : false) : false;
type ValueOf<F> = F extends { readonly _value?: infer V } ? V : never;
export type Values<F extends Fields> = {
  -readonly [K in keyof F as IsOptional<F[K]> extends true ? never : K]: Exclude<ValueOf<F[K]>, undefined>;
} & {
  -readonly [K in keyof F as IsOptional<F[K]> extends true ? K : never]?: Exclude<ValueOf<F[K]>, undefined>;
};

const make =
  <Value>() =>
  <Type extends FieldType>(type: Type) =>
  <const Options extends Common>(options?: Options): Field<Value, Options, Type> =>
    ({ type, ...options }) as Field<Value, Options, Type>;

export const text = make<string>()('text');
export const number = make<number>()('number');
export const count = make<number>()('count');
export const percent = make<number>()('percent');
export const bytes = make<number>()('bytes');
export const rate = make<number>()('rate');
export const duration = make<number>()('duration');
export const temperature = make<number>()('temperature');
export const power = make<number>()('power');
export const energy = make<number>()('energy');
export const money = make<number>()('money');
export const time = make<number>()('time');
export const flag = make<boolean>()('flag');
export const link = make<string>()('link');
export const address = make<string>()('address');
export const logo = make<string>()('logo');
export const version = make<string>()('version');
export const secret = make<string>()('secret');
export const texts = make<string[]>()('texts');
export const addresses = make<string[]>()('addresses');
export const points = make<[x: number, y: number, size: number][]>()('points');

export const state = <
  const States extends Record<string, readonly [label: string, tone: Tone]>,
  const Options extends Common,
>(
  states: States,
  options?: Options,
): Field<keyof States & string, Options, 'state'> =>
  ({
    type: 'state',
    states: Object.fromEntries(Object.entries(states).map(([id, [label, tone]]) => [id, { label, tone }])),
    ...options,
  }) as Field<keyof States & string, Options, 'state'>;

export const choice = <const Choices extends Record<string, string>, const Options extends Common>(
  choices: Choices,
  options?: Options,
): Field<keyof Choices & string, Options, 'choice'> =>
  ({ type: 'choice', choices, ...options }) as Field<keyof Choices & string, Options, 'choice'>;

export const choices = <const Choices extends Record<string, string>, const Options extends Common>(
  list: Choices,
  options?: Options,
): Field<(keyof Choices & string)[], Options, 'choices'> =>
  ({ type: 'choices', choices: list, ...options }) as Field<(keyof Choices & string)[], Options, 'choices'>;

export const ref = <const Options extends Common>(kind: string, options?: Options): Field<string, Options, 'ref'> =>
  ({ type: 'ref', kind, ...options }) as Field<string, Options, 'ref'>;
export const refs = <const Options extends Common>(kind: string, options?: Options): Field<string[], Options, 'refs'> =>
  ({ type: 'refs', kind, ...options }) as Field<string[], Options, 'refs'>;
export const rows = <const F extends Fields, const Options extends Common>(
  fields: F,
  options?: Options,
): Field<Values<F>[], Options, 'rows'> =>
  ({ type: 'rows', fields, ...options }) as unknown as Field<Values<F>[], Options, 'rows'>;

const measured: ReadonlySet<FieldType> = new Set([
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
export const isMeasured = (field: FieldInfo) => measured.has(field.type);

const sentence = (key: string) => {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
export const labelOf = (key: string, field?: FieldInfo) => field?.label ?? sentence(key);
