import type { TrustStore } from '../host/trust.ts';
import type { Seen, Trust } from '../host/types.ts';

interface Attempt {
  from: string | undefined;
  seen: Map<string, Seen>;
}

export const createTrial = (kept: TrustStore) => {
  const attempts = new Map<string, Attempt>();
  const trust: Trust = {
    known(link, place) {
      const attempt = attempts.get(link);
      if (!attempt) return kept.known(link, place);
      const seen = attempt.seen.get(place)?.fingerprint;
      return seen ?? (attempt.from === undefined ? undefined : kept.known(attempt.from, place));
    },
    remember(link, place, seen) {
      const attempt = attempts.get(link);
      if (attempt) attempt.seen.set(place, seen);
      else kept.remember(link, place, seen);
    },
  };
  return {
    trust,
    kept,
    begin: (link: string, from: string | undefined) => attempts.set(link, { from, seen: new Map() }),
    accept(link: string, connection: string) {
      const attempt = attempts.get(link);
      attempts.delete(link);
      for (const [place, one] of attempt?.seen ?? []) kept.remember(connection, place, one);
    },
    drop: (link: string) => attempts.delete(link),
  };
};
export type Trial = ReturnType<typeof createTrial>;
