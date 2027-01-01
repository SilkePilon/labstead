import { samplesOf } from '../../_checks/metrics.ts';

const ANY = 'authelia_';
const FIRST_STEP = 'authelia_authn';
const PASSKEY = 'authelia_authn_passkey';
const SECOND_STEP = 'authelia_authn_second_factor';

export function countsOf(text: string) {
  const samples = samplesOf(text);
  if (!samples.some(({ name }) => name.startsWith(ANY))) return {};
  const sumOf = (names: string[], success: string) =>
    samples
      .filter(({ name, labels }) => names.includes(name) && labels.success === success)
      .reduce((sum, { value }) => sum + value, 0);
  return {
    signIns: sumOf([FIRST_STEP, PASSKEY], 'true'),
    failures: sumOf([FIRST_STEP, PASSKEY, SECOND_STEP], 'false'),
  };
}
