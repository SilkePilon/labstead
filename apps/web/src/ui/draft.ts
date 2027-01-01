import { useEffect, useRef, useState } from 'react';

const QUIET = 380;

export function useDraft(value: number, save: (value: number) => void) {
  const [draft, setDraft] = useState<number | null>(null);
  const now = useRef({ value, save, draft, timer: 0 });
  now.current.value = value;
  now.current.save = save;

  const settle = () => {
    const { draft, value, save, timer } = now.current;
    clearTimeout(timer);
    if (draft === null) return;
    now.current.draft = null;
    if (draft !== value) save(draft);
    setDraft(null);
  };
  const move = (next: number) => {
    const at = now.current;
    clearTimeout(at.timer);
    if (next === (at.draft ?? at.value)) return;
    at.draft = next;
    setDraft(next);
  };
  const turn = (to: (from: number) => number) => {
    move(to(now.current.draft ?? now.current.value));
    now.current.timer = window.setTimeout(settle, QUIET);
  };
  useEffect(() => settle, []);
  return { value: draft ?? value, moving: draft !== null, move, turn, settle };
}
