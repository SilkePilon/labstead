import type { Gate } from './gate.ts';
import type { Build } from './oci.ts';
import { dateOf } from './oci.ts';
import type { ImageRef } from './ref.ts';

export interface HubTag {
  name: string;
  digest: string | null;
  pushed: number | null;
  builds: Build[];
}
interface RawTag {
  name: string;
  digest?: string;
  last_updated?: string;
  tag_last_pushed?: string;
  images?: { architecture: string; os: string; digest?: string; size: number }[];
}

const ended =
  /\b(deprecated|no longer (maintained|supported|updated|being)|not maintained|unmaintained|discontinued|end[- ]of[- ]life|has (been )?moved to|archived|obsolete)\b/i;

const shaped = (raw: RawTag): HubTag => {
  const builds = (raw.images ?? [])
    .filter(({ os, architecture, digest }) => os === 'linux' && architecture !== 'unknown' && digest)
    .map(({ architecture, digest, size }) => ({ arch: architecture, digest: digest!, size }));
  return {
    name: raw.name,
    digest: raw.digest ?? (builds.length === 1 ? builds[0]!.digest : null),
    pushed: dateOf(raw.tag_last_pushed ?? raw.last_updated),
    builds,
  };
};

export const createHub = (gate: Gate) => {
  const base = ({ path }: ImageRef) => {
    const [space, ...name] = path.split('/');
    return `https://hub.docker.com/v2/namespaces/${space}/repositories/${name.join('/')}/tags`;
  };
  return {
    async tag(ref: ImageRef, tag: string): Promise<HubTag | null> {
      const reply = await gate.ask(`${base(ref)}/${encodeURIComponent(tag)}`, { ok: [404] });
      return reply.status === 404 ? null : shaped(reply.json<RawTag>());
    },
    async newest(ref: ImageRef): Promise<HubTag[]> {
      const reply = await gate.ask(`${base(ref)}?page_size=100&ordering=last_updated`);
      return reply.json<{ results: RawTag[] }>().results.map(shaped);
    },
    async retired(ref: ImageRef): Promise<{ text: string; note?: string } | undefined> {
      const reply = await gate.ask(base(ref).replace(/\/tags$/, ''), { ok: [404] });
      if (reply.status === 404) return undefined;
      const { description = '', full_description } = reply.json<{
        description?: string;
        full_description?: string | null;
      }>();
      const opening = (full_description ?? '').replace(/^#.*$/gm, '').trim().slice(0, 400);
      const sentence = [description, ...opening.split(/(?<=[.!])\s+|\n+/)].find((one) => ended.test(one));
      return sentence
        ? {
            text: 'Deprecated',
            note: sentence
              .replace(/[*_`#>]|\[|\]\([^)]*\)/g, '')
              .trim()
              .slice(0, 140),
          }
        : undefined;
    },
  };
};
export type Hub = ReturnType<typeof createHub>;
