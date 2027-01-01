const DAY = 86_400_000;
const reasons: [RegExp, string][] = [
  [/ECONNREFUSED|connection refused/, 'Connection refused'],
  [/ENOTFOUND|EAI_AGAIN|no such host|server misbehaving/, 'The name is not known'],
  [/EHOSTUNREACH|ENETUNREACH|no route to host|network is unreachable/, 'The host cannot be reached'],
  [/timeout|timed out|ETIMEDOUT|aborted|deadline exceeded/i, 'No answer in time'],
  [/certificate has expired/i, 'The certificate has expired'],
  [/certificate/i, 'The certificate is not trusted'],
];

export const hostOf = (target: string | undefined) => {
  const host = target?.replace(/^\w+:\/\//, '').split(/[/:?#]/)[0];
  return host || undefined;
};
export function problemOf(text: string | null | undefined): string | undefined {
  if (!text) return undefined;
  const code = text.match(/status code (\d{3})/)?.[1];
  if (code) return `HTTP ${code}`;
  return reasons.find(([pattern]) => pattern.test(text))?.[1] ?? text.slice(0, 120);
}

export const endOf = (days: number) => (Math.floor(Date.now() / DAY) + days + 1) * DAY;
