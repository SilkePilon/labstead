import { policySchema, rulesSchema, type UpdatePolicy, type UpdateRules } from '@labstead/protocol';
import type { Json } from '@labstead/sdk';
import { z } from 'zod';
import type { FileSection, Who } from '../core.ts';

const fileSchema = z.strictObject({
  rules: rulesSchema.partial().optional(),
  exceptions: z.record(z.string().max(300), policySchema).optional(),
});
export interface SectionOptions {
  rules(): UpdateRules;
  policies(): Record<string, UpdatePolicy>;
  save(rules: Partial<UpdateRules>, policies: Record<string, UpdatePolicy>, who: Who): void;
}

export const updatesSection = ({ rules, policies, save }: SectionOptions): FileSection => ({
  key: 'updates',
  write() {
    const exceptions = policies();
    return { rules: rules(), ...(Object.keys(exceptions).length && { exceptions }) } as unknown as Json;
  },
  read(value, line) {
    const found = fileSchema.safeParse(value ?? {});
    if (!found.success)
      return {
        faults: found.error.issues.map(({ path, message }) => ({
          line: line(...(path as (string | number)[])),
          text: message,
        })),
        changes: [],
        apply() {},
      };
    const next = found.data;
    const changed = JSON.stringify({ ...rules(), ...next.rules }) !== JSON.stringify(rules());
    const moved = value !== undefined && JSON.stringify(next.exceptions ?? {}) !== JSON.stringify(policies());
    return {
      faults: [],
      changes: [...(changed ? ['Rules for updates'] : []), ...(moved ? ['Exceptions for updates'] : [])],
      apply: (who) => {
        if (changed || moved) save(next.rules ?? {}, next.exceptions ?? {}, who);
      },
    };
  },
});
