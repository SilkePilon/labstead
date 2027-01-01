import { type PluginGroup, pluginGroups } from '@labstead/sdk';
import { z } from 'zod';

const MIB = 2 ** 20;
const sizes: Record<string, number> = { MB: MIB, GB: 1024 * MIB, TB: 1024 ** 2 * MIB };
const sizeText = /^(\d+(?:\.\d+)?) (MB|GB|TB)$/;
export const readSize = (text: string): number => {
  const [, amount, unit] = sizeText.exec(text) ?? [];
  return Number(amount) * sizes[unit!]!;
};

const id = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'Use small letters, digits and dashes');
const size = z.string().regex(sizeText, 'Write a size like 512 MB');
const path = z.string().startsWith('/');
const port = z.number().int().min(1).max(65_535);
const label = z.string().min(2).max(40);
const sentence = z.string().min(4).max(200);
const web = z.url({ protocol: /^https$/ });

const service = z.strictObject({
  use: z.string().optional(),
  image: z
    .string()
    .regex(/^[a-z0-9.-]+\.[a-z]+\/[a-z0-9._/-]+:[\w.-]+$/, 'Write the registry, the name and the version')
    .optional(),
  command: z.array(z.string()).optional(),
  web: port.optional(),
  open: z
    .record(
      id,
      z.strictObject({
        port,
        protocol: z.enum(['tcp', 'udp', 'both']).default('tcp'),
        label,
        fixed: z.boolean().default(false),
      }),
    )
    .default({}),
  inner: z.array(port).default([]),
  data: z.record(id, z.union([path, z.strictObject({ path, size })])).default({}),
  folders: z.record(id, z.union([path, z.strictObject({ path, readOnly: z.literal(true) })])).default({}),
  devices: z.record(id, path).default({}),
  socket: z.boolean().default(false),
  variables: z
    .record(z.string().regex(/^[A-Za-z_][\w.-]*$/), z.union([z.string(), z.number(), z.boolean()]))
    .default({}),
  health: z.strictObject({ path: path.optional(), command: z.string().optional(), port: port.optional() }).optional(),
  needs: z.array(id).default([]),
  owner: z
    .string()
    .regex(/^\d+:\d+$/)
    .optional(),
  user: z.string().optional(),
  capabilities: z.array(z.string().regex(/^[A-Z_]+$/)).optional(),
  sharedMemory: size.optional(),
  network: z.literal('host').optional(),
});

export const appFile = z.strictObject({
  name: z.string().min(2).max(40),
  what: z.string().min(8).max(90),
  group: z.enum(pluginGroups as unknown as [PluginGroup, ...PluginGroup[]]),
  logo: z.string().optional(),
  link: web,
  docs: z.array(web).min(1),
  memory: size,
  processors: z.array(z.enum(['amd64', 'arm64', 'arm'])).min(1),
  also: z.array(z.string()).default([]),
  port: port.optional(),
  https: z.boolean().default(false),
  services: z.record(id, service),
  secrets: z
    .record(
      id,
      z.strictObject({
        label: label.optional(),
        what: sentence.optional(),
        length: z.number().int().min(12).max(128).default(32),
        hex: z.boolean().default(false),
      }),
    )
    .default({}),
  ask: z
    .record(
      id,
      z.strictObject({
        label,
        what: sentence.optional(),
        type: z.enum(['text', 'secret', 'choice', 'flag']).default('text'),
        choices: z.array(z.string()).optional(),
        default: z.string().optional(),
        optional: z.boolean().default(false),
      }),
    )
    .default({}),
  folders: z
    .record(
      id,
      z.strictObject({
        label,
        what: sentence.optional(),
        like: z.enum(['series', 'movies', 'music', 'books', 'photos', 'videos', 'files', 'downloads', 'other']),
      }),
    )
    .default({}),
  devices: z
    .record(id, z.strictObject({ label, what: sentence.optional(), path, optional: z.boolean().default(false) }))
    .default({}),
  address: z.strictObject({ what: sentence.optional(), secure: z.boolean().default(false) }).optional(),
  connect: z.record(id, z.record(z.string(), z.string())).default({}),
  offers: z.array(id).default([]),
  wants: z.record(id, z.strictObject({ what: sentence, must: z.boolean().default(false) })).default({}),
  notes: z.array(sentence).default([]),
  latest: sentence.optional(),
});
export type AppFile = z.infer<typeof appFile>;
export const partFile = z.record(id, service);
export type ServiceFile = z.infer<typeof service>;
export interface StoreEntry extends AppFile {
  id: string;
}

export const join = (part: ServiceFile, own: ServiceFile, given: object): ServiceFile => ({
  ...part,
  ...Object.fromEntries(Object.entries(own).filter(([key]) => key in given)),
  variables: { ...part.variables, ...own.variables },
  use: undefined,
});

export const used = (text: string) =>
  [...text.matchAll(/\{([a-z]+)(?:\.([a-z0-9-]+))?\}/g)].map(([, kind, name]) => ({ kind: kind!, name }));
export const known = /^(zone|user|group|address|host|port|secret|ask|app)$/;
export const textsOf = ({ variables, command = [], health, user }: ServiceFile): string[] => [
  ...Object.values(variables).map(String),
  ...command,
  health?.command ?? '',
  user ?? '',
];
