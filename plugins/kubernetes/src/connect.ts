import { theCluster } from './live/cluster.ts';
import { distroName, distroOf } from './read/distro.ts';
import { type AnyLab, eachOfRights } from './rights.ts';

export async function testConnection(
  lab: AnyLab,
): Promise<{ name: string; version: string; about: string; cannot: string[] }> {
  const cluster = theCluster();
  await cluster.prime(lab);
  const distro = distroOf(cluster.version, cluster.reflectors.nodes.all);
  const { cannot, about } = await eachOfRights(lab, cluster);
  return { name: distroName(distro), version: cluster.version, about, cannot };
}
