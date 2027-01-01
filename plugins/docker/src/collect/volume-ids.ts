import type { Unit } from '../apps/unit.ts';

const system =
  /^\/(proc|sys|dev|run|boot|lib|usr|bin|sbin|var\/run|var\/lib\/docker|var\/log)?(\/|$)|^\/etc\/(localtime|timezone|passwd|group|hosts|machine-id|resolv\.conf|os-release|ssl|letsencrypt)(\/|$)|\.sock$/;
const fileLike =
  /\/[^/]+\.(conf|ya?ml|json|toml|ini|env|cfg|xml|txt|sh|py|js|crt|pem|key|cer|list|properties|sql)$|\/(Caddyfile|Dockerfile|Corefile)$/i;

export const isData = (path: string) => !system.test(path) && !fileLike.test(path);

export function volumesOf({ details, seen }: Pick<Unit, 'details' | 'seen'>): string[] {
  const mounts = details?.Mounts ?? seen.Mounts ?? [];
  return [
    ...new Set(
      mounts.flatMap(({ Type, Name, Source }) => {
        if (Type === 'volume' && Name) return [Name];
        return Type === 'bind' && isData(Source) ? [Source] : [];
      }),
    ),
  ];
}
