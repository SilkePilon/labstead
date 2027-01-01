import { explain } from '../engine/errors.ts';
import type { AnyLab } from '../engine/types.ts';
import { findTarget, type Held } from './find.ts';

export async function joinNetwork(
  lab: AnyLab,
  { item, input }: { item: Held; input: { network: string } },
): Promise<void> {
  const { main } = await findTarget(lab, item);
  const { network } = input;
  if (Object.hasOwn(main.details?.NetworkSettings.Networks ?? {}, network)) return;
  await lab.post(`/networks/${encodeURIComponent(network)}/connect`, { Container: main.seen.Id }).catch((error) => {
    throw explain(error, `Network ${network}`);
  });
  lab.note(`Add the network ${network} to the Compose file of ${main.name} to keep it after an update`);
  lab.refresh('containers');
}
