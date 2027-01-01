import { useEffect, useState } from 'react';
import { at } from '../live/base';
import { faultOf, run } from '../live/call';
import { useInside } from '../live/session';

const bytesOf = (key: string) =>
  Uint8Array.from(atob(key.replaceAll('-', '+').replaceAll('_', '/')), (sign) => sign.charCodeAt(0));
const isApple = () =>
  /iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);
const browserName = () => {
  const { userAgent } = navigator;
  const [, name = 'Browser'] =
    /(Edg|OPR|Firefox|Chrome|Safari)\//.exec(userAgent.replace(/Chrome\/(?=.*(Edg|OPR)\/)/, '')) ?? [];
  const place = /iPhone|iPad|Android|Windows|Mac|Linux/.exec(userAgent)?.[0];
  return [({ Edg: 'Edge', OPR: 'Opera' } as Record<string, string>)[name] ?? name, place].filter(Boolean).join(' on ');
};

export function whyNot(key: string | null): string {
  if (!key) return 'Not available on this site';
  if (!isSecureContext) return 'Needs an https address';
  if (!('serviceWorker' in navigator) || !('PushManager' in window))
    return isApple() ? 'Needs this site on the home screen' : 'Not supported by this browser';
  return Notification.permission === 'denied' ? 'Blocked in the settings of this browser' : '';
}

const current = async () => {
  const place = await navigator.serviceWorker.getRegistration(at('/'));
  return (await place?.pushManager.getSubscription()) ?? null;
};
async function turnOn(key: string) {
  const place = await navigator.serviceWorker.register(at('/push.js'), { scope: at('/') });
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications were not allowed');
  await navigator.serviceWorker.ready;
  const made = await place.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesOf(key) });
  const { endpoint, keys } = made.toJSON();
  try {
    await run('push.add', {
      endpoint: endpoint!,
      keys: { p256dh: keys!.p256dh!, auth: keys!.auth! },
      name: browserName(),
    });
  } catch (error) {
    await made.unsubscribe();
    throw error;
  }
}
async function turnOff() {
  const made = await current();
  if (!made) return;
  await run('push.remove', { endpoint: made.endpoint });
  await made.unsubscribe();
}

export function usePush() {
  const key = useInside((boot) => boot.push, null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState('');
  const why = whyNot(key);
  useEffect(() => {
    if (!why) void current().then((made) => setOn(made !== null));
  }, [why]);
  const turn = async (next: boolean) => {
    setBusy(true);
    setFault('');
    try {
      await (next ? turnOn(key!) : turnOff());
      setOn(next);
    } catch (error) {
      setFault(faultOf(error));
    }
    setBusy(false);
  };
  return { on, busy, why, fault, turn };
}
