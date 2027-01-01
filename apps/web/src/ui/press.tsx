import type { HTMLAttributes, KeyboardEvent, Ref } from 'react';

export function Pressable({
  onClick,
  ...rest
}: Omit<HTMLAttributes<HTMLDivElement>, 'onClick'> & { onClick: () => void; ref?: Ref<HTMLDivElement> }) {
  const press = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
    event.preventDefault();
    onClick();
  };
  return <div {...rest} role="button" tabIndex={0} onClick={onClick} onKeyDown={press} />;
}
