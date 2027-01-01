import type { SettingsPatch } from '@labstead/protocol';
import { useEffect, useRef, useState } from 'react';
import { faultOf } from '../live/call';
import { saveSettings } from '../live/hooks';
import { signal } from '../state/signal';

export const faults = signal<{ text: string }>({ text: '' });
export const save = (patch: SettingsPatch) =>
  saveSettings(patch).then(
    () => faults.set({ text: '' }),
    (error) => faults.set({ text: faultOf(error) }),
  );

const PAUSE = 600;
export function useTyped(value: string, send: (text: string) => unknown) {
  const [text, setText] = useState<string | null>(null);
  const now = useRef({ text, send, timer: 0 });
  now.current.send = send;
  const settle = () => {
    clearTimeout(now.current.timer);
    if (now.current.text !== null) now.current.send(now.current.text);
    now.current.text = null;
  };
  useEffect(() => settle, []);
  useEffect(() => {
    if (now.current.text === null) setText(null);
  }, [value]);
  return {
    text: text ?? value,
    type(next: string) {
      clearTimeout(now.current.timer);
      now.current.text = next;
      setText(next);
      now.current.timer = window.setTimeout(settle, PAUSE);
    },
  };
}
