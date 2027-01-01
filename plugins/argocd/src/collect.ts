import { type AnyLab, listAll } from '../../kubernetes/src/api/client.ts';
import { resources } from '../../kubernetes/src/api/resources.ts';
import { FileFinder } from '../../kubernetes/src/gitops/files.ts';
import { linkApps, linkItems } from '../../kubernetes/src/gitops/link.ts';
import { isCommit } from '../../kubernetes/src/gitops/source.ts';
import { type Application, keyOf, readApplication, webLink } from './apps.ts';
import { applications, follow, ready } from './store.ts';

const files = new FileFinder();
let site: string | undefined;

async function findSite(lab: AnyLab, apps: Application[]): Promise<void> {
  const space = apps[0]?.space ?? 'argocd';
  const maps = await listAll(lab, resources.configMaps, { space, fields: 'metadata.name=argocd-cm' }).catch(() => []);
  const url = maps[0]?.data?.url;
  if (url && /^https?:\/\//.test(url) && !/argocd\.example\.com/.test(url)) {
    site = url.replace(/\/$/, '');
    return;
  }
  const ingresses = await listAll(lab, resources.ingresses, { space }).catch(() => []);
  const rule = ingresses
    .flatMap(({ spec }) =>
      (spec?.rules ?? []).map((one: { host?: string }) => ({
        host: one.host,
        secure: spec?.tls !== undefined || /tailscale/.test(spec?.ingressClassName ?? ''),
      })),
    )
    .find(({ host }) => host);
  site = rule && `${rule.secure ? 'https' : 'http'}://${rule.host}`;
}

const read = (apps: Application[]) => apps.map((app) => readApplication(app, site));

export const collectors = {
  apps: {
    every: '1m' as const,
    gives: ['gitops' as const],
    run: async (lab: AnyLab) => {
      const apps = await ready(lab);
      if (site === undefined) await findSite(lab, apps);
      return { gitops: read(apps) };
    },
  },
  links: {
    every: '2m' as const,
    gives: ['app' as const],
    details: true,
    run: async (lab: AnyLab) => {
      const apps = await ready(lab);
      const byKey = new Map(apps.map((app) => [keyOf(app), app]));
      const links = await linkApps(lab, byKey);
      const wanted = apps.flatMap((app) => {
        const place = app.places.find(({ branch }) => !isCommit(branch));
        const piece =
          app.pieces.find(
            ({ kind, name }) => /^(Deployment|StatefulSet|DaemonSet|CronJob)$/.test(kind) && name.startsWith(app.name),
          ) ?? app.pieces.find(({ kind }) => /^(Deployment|StatefulSet|DaemonSet|CronJob)$/.test(kind));
        return place && piece && app.revision ? [{ key: keyOf(app), revision: app.revision, place, piece }] : [];
      });
      await files.look(lab, wanted);
      return {
        app: linkItems(links, (key) => {
          const app = byKey.get(key)!;
          const file = files.get(key);
          return {
            ...(app.repo ? { repo: webLink(app.repo) } : {}),
            ...(app.path ? { repoPath: app.path } : {}),
            ...(file ? { file } : {}),
            ...app.from,
          };
        }),
      };
    },
  },
};

export async function watch(lab: AnyLab): Promise<void> {
  let dirty = false;
  const publish = async () => {
    while (!lab.signal.aborted) {
      if (dirty) {
        dirty = false;
        lab.publish({ gitops: read(applications()) });
      }
      await lab.sleep(1000);
    }
  };
  await Promise.race([
    follow(lab, () => {
      dirty = true;
    }),
    publish(),
  ]);
}
