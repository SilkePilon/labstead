import { Flick } from '../../ui/light';
import { AMBER } from '../machines/lib';
import type { AdblockNow } from './use-adblock';

export const Pause = ({ now: { paused, toggle } }: { now: AdblockNow }) =>
  toggle ? (
    <span className="contents" title={toggle.fault}>
      <Flick
        on={paused}
        tone={AMBER}
        label={toggle.busy ? (paused ? 'Resuming…' : 'Pausing…') : toggle.fault ? 'Retry' : paused ? 'Paused' : 'Pause'}
        run={() => !toggle.busy && toggle.run()}
      />
    </span>
  ) : null;
