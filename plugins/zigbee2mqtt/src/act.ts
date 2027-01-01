import { HostError, type Item } from '@labstead/sdk';
import { type Bridge, use } from './bridge.ts';
import type { BridgeLab } from './options.ts';

const LONGEST_JOIN = 254;

export const join = (lab: BridgeLab, seconds: number) =>
  use(lab, (bridge) => bridge.ask('permit_join', { time: Math.min(LONGEST_JOIN, Math.round(seconds)) }));

export const restart = async (lab: BridgeLab) => {
  await use(lab, (bridge) =>
    bridge.ask('restart', {}).catch((error: unknown) => {
      if (error instanceof HostError && error.code === 'connect') return;
      throw error;
    }),
  );
};

const progressOf = (bridge: Bridge, name: string) => bridge.values.get(name)?.update?.progress;

export const install = (lab: BridgeLab, { id }: Item) =>
  use(lab, async (bridge) => {
    const name = bridge.devices.find(({ ieee_address }) => ieee_address === id)?.friendly_name;
    if (!name) throw new HostError('missing', 'This device is gone');
    lab.step('Installing…');
    let isDone = false;
    const installing = bridge.ask('device/ota_update/update', { id }).finally(() => {
      isDone = true;
    });
    installing.catch(() => undefined);
    for (let told: number | undefined; !isDone; ) {
      await Promise.race([installing, lab.sleep('3s')]);
      const progress = progressOf(bridge, name);
      if (!isDone && progress !== undefined && progress !== told) lab.step('Installing…', progress);
      told = progress;
    }
    await installing;
    lab.refresh('devices');
  });
