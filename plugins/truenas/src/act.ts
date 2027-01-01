import type { app, Item, machine } from '@labstead/sdk';
import { follow } from './follow.ts';
import type { NasLab } from './options.ts';
import { use } from './session.ts';

type Power = 'start' | 'shutdown' | 'reboot' | 'powerOff';
const guestCalls: Record<Power, string> = {
  start: 'vm.start',
  shutdown: 'vm.stop',
  reboot: 'vm.restart',
  powerOff: 'vm.poweroff',
};
const steps = { start: 'Starting…', stop: 'Stopping…', redeploy: 'Restarting…' };

export const changeApp = (lab: NasLab, item: Pick<Item<typeof app>, 'id'>, how: keyof typeof steps) =>
  use(lab, async (session) => {
    await follow(lab, session, await session.call<number>(`app.${how}`, item.id), steps[how]);
    lab.refresh('system');
  });

export const power = (lab: NasLab, item: Pick<Item<typeof machine>, 'id'>, how: Power) =>
  use(lab, async (session) => {
    const guest = /^vm\/(\d+)$/.exec(item.id)?.[1];
    if (guest) {
      const answer = await session.call<number | null>(guestCalls[how], Number(guest));
      if (typeof answer === 'number') await follow(lab, session, answer);
      lab.refresh('system');
      return;
    }
    await session.call(how === 'reboot' ? 'system.reboot' : 'system.shutdown', 'Asked from Labstead');
  });
