import type { Grade, UpdateTarget } from '@labstead/protocol';
import type { ReactNode } from 'react';
import { HeadLight, Mark } from './Marks';

export function Head({
  target,
  grade,
  done,
  under,
  side,
  note,
}: {
  target: UpdateTarget;
  grade: Grade;
  done?: boolean;
  under: ReactNode;
  side?: ReactNode;
  note?: ReactNode;
}) {
  return (
    <header className="up-head">
      <HeadLight grade={grade} done={done} />
      <Mark target={target} size={54} />
      <span className="text">
        <h3 className="cut">{target.name}</h3>
        {under}
      </span>
      {(side || note) && (
        <span className="up-age">
          {side}
          {note && <span>{note}</span>}
        </span>
      )}
    </header>
  );
}
