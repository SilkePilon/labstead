import { webLink } from '../../argocd/src/apps.ts';
import type { AnyLab } from '../../kubernetes/src/api/client.ts';
import { FileFinder } from '../../kubernetes/src/gitops/files.ts';
import { linkApps, linkItems } from '../../kubernetes/src/gitops/link.ts';
import { keyOf } from './items.ts';
import { follow, items, overview, ready } from './store.ts';

const files = new FileFinder();
const runs = /^(Deployment|StatefulSet|DaemonSet|CronJob)$/;

export const collectors = {
  apps: {
    every: '1m' as const,
    gives: ['gitops' as const],
    run: async (lab: AnyLab) => ({ gitops: (await ready(lab)).read() }),
  },
  links: {
    every: '2m' as const,
    gives: ['app' as const],
    details: true,
    run: async (lab: AnyLab) => {
      const view = await ready(lab);
      const list = items().sort(
        (a, b) =>
          Number(b.kind === 'HelmRelease') - Number(a.kind === 'HelmRelease') || a.pieces.length - b.pieces.length,
      );
      const byKey = new Map(list.map((item) => [keyOf(item), { ...item, name: item.release?.name ?? item.name }]));
      const links = await linkApps(lab, byKey);
      const wanted = list.flatMap((item) => {
        const place = view.placeOf(item);
        const piece =
          item.kind === 'HelmRelease'
            ? { kind: 'HelmRelease', space: item.space, name: item.name }
            : item.pieces.find(({ kind }) => runs.test(kind));
        const revision = view.commitOf(item);
        return place && piece && revision ? [{ key: keyOf(item), revision, place, piece }] : [];
      });
      await files.look(lab, wanted);
      return {
        app: linkItems(links, (key) => {
          const item = list.find((one) => keyOf(one) === key)!;
          const place = view.placeOf(item);
          const file = files.get(key);
          return {
            ...(place ? { repo: webLink(place.repo), repoPath: place.path || '/' } : {}),
            ...(file ? { file } : {}),
            ...view.chartOf(item),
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
        lab.publish({ gitops: overview().read() });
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
