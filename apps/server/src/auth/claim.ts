import { timingSafeEqual } from 'node:crypto';
import type { Visit } from '../http/visit.ts';
import { Problem } from '../problem.ts';
import { hashCode, newCode } from './codes.ts';

const OPEN = 30 * 60_000;

export const createClaim = (now: () => number = Date.now) => {
  const code = newCode(3);
  const hash = Buffer.from(hashCode(code));
  const until = now() + OPEN;
  const needsCode = (visit: Visit) => !visit.home || now() > until;
  return {
    code,
    needsCode,
    check(visit: Visit, given: string | undefined) {
      if (!needsCode(visit)) return;
      if (!given) throw new Problem(403, 'code', 'Enter the setup code. It is in the log');
      if (!timingSafeEqual(Buffer.from(hashCode(given)), hash))
        throw new Problem(403, 'code', 'This code is not correct. It is in the log');
    },
  };
};
export type Claim = ReturnType<typeof createClaim>;
