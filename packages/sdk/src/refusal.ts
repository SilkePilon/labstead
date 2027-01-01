export type Refusal = 'key' | 'credit' | 'denied' | 'busy' | 'down';

const wrongKey = /(incorrect|invalid|wrong) api[- ]?key|api key not valid/i;
const noCredit =
  /insufficient[ _](balance|credit|quota|funds)|(balance|quota) is insufficient|exceeded_current_quota|credit balance|any credits|arrearage|overdue|payment required/i;
const tooFast = /rate.?limit|too many requests|resource.?exhausted/i;

export function refusalOf(status: number | undefined, text: string): Refusal | undefined {
  if (status === 402 || status === 412 || noCredit.test(text)) return 'credit';
  if (status === 401 || wrongKey.test(text)) return 'key';
  if (status === 403) return 'denied';
  if (status === 429 || (status === undefined && tooFast.test(text))) return 'busy';
  return status !== undefined && status >= 500 ? 'down' : undefined;
}
