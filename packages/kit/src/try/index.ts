import type { Json } from '@labstead/sdk';
import type { Built } from '../build/index.ts';
import type { Network } from '../stage/network.ts';
import { openStage, type Stage, type StageOptions } from '../stage/stage.ts';
import { hostNetwork } from './host.ts';

export interface TryOptions
  extends Pick<StageOptions, 'onLog' | 'onPublish' | 'onRefresh' | 'onStep' | 'onPrint' | 'seen' | 'keep'> {
  built: Built;
  fields: Record<string, string>;
  settings?: Record<string, Json>;
  anyCertificate?: boolean;
  wrap?(network: Network): Network;
  onSeen?(place: string, fingerprint: string): void;
}

export async function tryPlugin({
  built,
  fields,
  settings,
  anyCertificate,
  wrap = (network) => network,
  onSeen,
  ...events
}: TryOptions): Promise<Stage> {
  const opened = Promise.withResolvers<Stage>();
  const network = await hostNetwork({
    plugin: built.plugin,
    fields,
    ...(anyCertificate === undefined ? {} : { anyCertificate }),
    session: async (signal) => (await opened.promise).openSession(signal),
    onSeen: (place, { fingerprint }) => onSeen?.(place, fingerprint),
  });
  const stage = await openStage({
    ...events,
    built,
    network: wrap(network),
    fields,
    ...(settings ? { settings } : {}),
  });
  opened.resolve(stage);
  return stage;
}
