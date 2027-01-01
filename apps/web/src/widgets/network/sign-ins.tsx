import { useState } from 'react';
import { Bars } from '../../dither/charts';
import { HOUR, useFormat } from '../../format';
import type { FaceProps } from '../kit';
import { Big, Empty, Pair, Under } from '../parts';
import { SourceFace } from '../source';
import { signInStacks, useSignIns } from './use-sign-ins';

const SHORT = 12;

export default function SignIns({ size }: FaceProps) {
  const format = useFormat();
  const now = useSignIns();
  const [hover, setHover] = useState<number | null>(null);
  const { list, state, sources, hours, from, isCounted, signIns, failures, users, unsafe, trouble } = now;
  const head = { icon: 'finger', title: 'Sign-ins', only: sources.only } as const;
  if (!list.length)
    return <SourceFace {...head}>{state !== 'loading' && <Empty>No sign-in service found</Empty>}</SourceFace>;
  const isSmall = size === '1x1';
  const isDown = trouble?.state === 'down';
  const hour = hover === null || isSmall ? undefined : hours[hover];
  const shown = hour ?? { signIns, failures };
  const aside = hour ? (
    format.clock(from + hover! * HOUR)
  ) : trouble && !isDown ? (
    <span className="warn-text">{trouble.problem ?? 'Degraded'}</span>
  ) : undefined;
  return (
    <SourceFace {...head} aside={isSmall || isDown ? undefined : aside}>
      {isDown ? (
        <Big value="Down" size={36} tone="bad" />
      ) : isCounted ? (
        <Big value={format.count(shown.signIns)} unit={isSmall ? undefined : 'in 24 hours'} />
      ) : (
        <Big
          value={users === undefined ? 'Running' : format.count(users)}
          unit={users === undefined ? undefined : 'users'}
        />
      )}
      {isSmall ? (
        <Under>{isDown ? trouble.name : isCounted ? `${format.count(failures)} failed` : undefined}</Under>
      ) : (
        <div className="pairs">
          {isCounted && <Pair label="Failed" value={format.count(shown.failures)} />}
          {unsafe !== undefined && <Pair label="Without 2FA" value={format.count(unsafe)} />}
        </div>
      )}
      {isCounted && (
        <Bars
          className={isSmall ? 'days short' : 'days'}
          stacks={signInStacks(isSmall ? hours.slice(-SHORT) : hours)}
          hover={isSmall ? null : hover}
          onHover={isSmall ? undefined : setHover}
        />
      )}
    </SourceFace>
  );
}
