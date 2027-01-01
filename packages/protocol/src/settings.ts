import { z } from 'zod';
import { call } from './call.ts';

export const settingsSchema = z.object({
  name: z.string().trim().min(1).max(30),
  units: z.object({
    temperature: z.enum(['celsius', 'fahrenheit']),
    clock: z.union([z.literal(24), z.literal(12)]),
    currency: z.string().max(4),
    energyPrice: z.number().min(0).max(1000),
    timeZone: z.string(),
  }),
  look: z.object({
    accent: z.string().regex(/^#[0-9a-f]{6}$/i),
    ground: z.enum(['glow', 'soft', 'plain']),
    health: z.boolean(),
    size: z.union([z.literal(90), z.literal(100), z.literal(110), z.literal(125)]),
    corners: z.enum(['round', 'small', 'none']),
    motion: z.boolean(),
  }),
  save: z.enum(['direct', 'commit', 'pull']),
  assistant: z.object({
    on: z.boolean(),
    model: z.string().nullable(),
    fast: z.string().nullable(),
    mode: z.enum(['read', 'ask', 'full']),
    investigate: z.boolean(),
    budget: z.number().nullable(),
  }),
  metrics: z.boolean(),
  icons: z.boolean(),
  limits: z.record(z.string(), z.number().nullable()),
  alerts: z.object({
    jobs: z.boolean(),
    updates: z.boolean(),
    muted: z.number().nullable(),
    channels: z.array(z.string()),
    quiet: z.object({ from: z.string(), to: z.string() }).nullable(),
  }),
});
export type Settings = z.infer<typeof settingsSchema>;
export const settingsPatch = z.object({
  name: settingsSchema.shape.name.optional(),
  units: settingsSchema.shape.units.partial().optional(),
  look: settingsSchema.shape.look.partial().optional(),
  save: settingsSchema.shape.save.optional(),
  assistant: settingsSchema.shape.assistant.partial().optional(),
  metrics: settingsSchema.shape.metrics.optional(),
  icons: settingsSchema.shape.icons.optional(),
  limits: settingsSchema.shape.limits.optional(),
  alerts: settingsSchema.shape.alerts.partial().optional(),
});
export type SettingsPatch = z.infer<typeof settingsPatch>;

export interface FileFault {
  line: number;
  text: string;
}
export const settings = {
  'settings.save': call<Settings>('access', 'Changes settings. Only what is sent changes')(settingsPatch),
  'settings.file': call<{ text: string }>('access', 'Reads all settings as homelab.yaml')(z.object({})),
  'settings.check': call<{ faults: FileFault[]; changes: string[] }>(
    'access',
    'Checks a homelab.yaml and shows what it would change',
  )(z.object({ text: z.string().max(200_000) })),
  'settings.apply': call<{ faults: FileFault[] }>(
    'access',
    'Applies a homelab.yaml, or returns its mistakes with line numbers',
  )(z.object({ text: z.string().max(200_000) })),
};
