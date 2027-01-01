const NOON = 12;

const dayOf = (text: unknown) => /^(\d{4})-(\d\d)-(\d\d)/.exec(String(text ?? ''));
const noonOf = (day: RegExpExecArray) => new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3]), NOON).getTime();

export const startOfToday = () => new Date().setHours(0, 0, 0, 0);

export const dateAhead = (days: number) => {
  const day = new Date();
  day.setDate(day.getDate() + days);
  return [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
};

export const dueOnDay = (text: unknown) => {
  const day = dayOf(text);
  if (!day || Number(day[1]) < 1970) return { state: 'open' as const };
  const dueAt = noonOf(day);
  return { dueAt, wholeDay: true, state: dueAt < startOfToday() ? ('overdue' as const) : ('open' as const) };
};

export const dueAtTime = (text: unknown) => {
  const dueAt = Date.parse(String(text ?? ''));
  if (!(dueAt > 0)) return { state: 'open' as const };
  return { dueAt, state: dueAt < Date.now() ? ('overdue' as const) : ('open' as const) };
};
