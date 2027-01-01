import { useState } from 'react';

export function Sure({
  label,
  sure,
  className = 'up-source',
  run,
}: {
  label: string;
  sure: string;
  className?: string;
  run: () => void;
}) {
  const [asked, setAsked] = useState(false);
  return (
    <button
      type="button"
      className={`${className}${asked ? ' stop' : ''}`}
      onBlur={() => setAsked(false)}
      onClick={() => {
        setAsked(!asked);
        if (asked) run();
      }}
    >
      {asked ? sure : label}
    </button>
  );
}
