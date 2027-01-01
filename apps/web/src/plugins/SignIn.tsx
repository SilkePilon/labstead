import { CopyButton } from '../components/arc/copy-button/copy-button';
import { Working } from '../dither/busy';
import { useFormat } from '../format';
import { Icon } from '../ui/icon';
import type { Connect } from './use-connect';

export const BusyAct = ({
  busy,
  icon,
  label,
  run,
}: {
  busy: boolean;
  icon: 'key' | 'network' | 'link';
  label: string;
  run: () => void;
}) => (
  <button
    type="button"
    className="act tall sign-in"
    aria-disabled={busy}
    data-state={busy ? 'busy' : undefined}
    onClick={() => !busy && run()}
  >
    <span className="act-icon">
      {busy && (
        <span className="lit-icon">
          <Working />
          <Icon name={icon} size={15} />
        </span>
      )}
      {label}
    </span>
  </button>
);

export function SignIn({ by, name }: { by: Connect; name: string }) {
  const format = useFormat();
  const { code } = by;
  if (!code)
    return (
      <BusyAct
        busy={by.step === 'code'}
        icon="key"
        label={by.step === 'code' ? 'Requesting code…' : `Sign in with ${name}`}
        run={by.signIn}
      />
    );
  return (
    <div className="sign-code" role="status">
      <p>
        <b className="tab">{code.code}</b>
        <CopyButton value={code.code} label="Copy code" iconOnly />
      </p>
      <a className="act main" href={code.link} target="_blank" rel="noreferrer">
        Enter code <Icon name="out" size={14} />
      </a>
      <span className="sign-note">
        Waiting for sign-in, until {format.clock(code.until)}
        <button type="button" className="key-help" onClick={by.cancel}>
          Cancel
        </button>
      </span>
    </div>
  );
}
