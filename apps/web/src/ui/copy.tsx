import { useEffect, useState } from 'react';

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const field = Object.assign(document.createElement('textarea'), { value: text });
    field.style.cssText = 'position:fixed;opacity:0';
    const root = document.querySelector('.sheet') ?? document.body;
    root.append(field);
    field.select();
    const done = document.execCommand('copy');
    field.remove();
    return done;
  }
}

export function Copy({
  label,
  text,
  main,
  onCopied,
}: {
  label: string;
  text: string;
  main?: boolean;
  onCopied?: () => void;
}) {
  const [state, setState] = useState<'done' | 'failed' | null>(null);
  useEffect(() => {
    if (!state) return;
    const id = setTimeout(() => setState(null), 2200);
    return () => clearTimeout(id);
  }, [state]);
  const copy = async () => {
    const done = await copyText(text);
    setState(done ? 'done' : 'failed');
    if (done) onCopied?.();
  };
  return (
    <button type="button" className={`act${main ? ' main' : ''}`} onClick={copy}>
      {state === 'done' ? 'Copied' : state === 'failed' ? 'Copy failed' : label}
    </button>
  );
}
