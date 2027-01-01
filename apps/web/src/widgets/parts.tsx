import { createContext, type ReactNode, useContext } from 'react';
import { Icon, type IconName } from '../ui/icon';
import { named } from '../ui/name';

export const Own = createContext<{ title?: string; warn?: number }>({});
export function Face({
  icon,
  title,
  aside,
  children,
  className,
}: {
  icon: IconName | ReactNode;
  title: ReactNode;
  aside?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const own = useContext(Own);
  return (
    <div className={`face ${className ?? ''}`}>
      <header>
        <span className="mark">
          {typeof icon === 'string' ? <Icon name={icon as IconName} size={14} weight={1.9} /> : icon}
        </span>
        <h3 className="cut">{named(own.title || title)}</h3>
        {aside != null && (
          <span className="aside cut tab">{typeof aside === 'string' ? <span>{aside}</span> : aside}</span>
        )}
      </header>
      {children}
    </div>
  );
}

export function Big({
  value,
  unit,
  size,
  tone,
}: {
  value: ReactNode;
  unit?: ReactNode;
  size?: number;
  tone?: 'bad' | 'warn';
}) {
  const { warn } = useContext(Own);
  const look =
    tone ??
    (warn !== undefined && typeof value === 'number' && value >= (unit === '°F' ? warn * 1.8 + 32 : warn)
      ? 'warn'
      : undefined);
  return (
    <p className={`big tab${look ? ` ${look}` : ''}`} style={size ? { fontSize: size } : undefined}>
      {value}
      {unit && <small>{unit}</small>}
    </p>
  );
}

export const Under = ({ children, tone }: { children: ReactNode; tone?: 'bad' | 'warn' }) => (
  <p className={`under cut tab${tone ? ` ${tone}` : ''}`}>{named(children)}</p>
);

export function Foot({ left, right }: { left?: ReactNode; right?: ReactNode }) {
  return (
    <p className="foot tab">
      <span className="cut">{named(left)}</span>
      {right != null && <span>{right}</span>}
    </p>
  );
}

export const FootAct = ({ children }: { children: ReactNode }) => <div className="foot-act">{children}</div>;

export function Pair({ label, value, tone }: { label: ReactNode; value: ReactNode; tone?: 'bad' }) {
  return (
    <span className="pair tab">
      <span>{label}</span>
      <b className={tone}>{value}</b>
    </span>
  );
}

export function Item({
  lead,
  title,
  note,
  end,
  onClick,
}: {
  lead: ReactNode;
  title: ReactNode;
  note?: ReactNode;
  end?: ReactNode;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="lead">{lead}</span>
      <span className="text">
        <b className="cut">{named(title)}</b>
        {note && <span className="cut">{note}</span>}
      </span>
      {end && <span className="end tab">{end}</span>}
    </>
  );
  return onClick ? (
    <button type="button" className="item" onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className="item">{body}</div>
  );
}

export const Empty = ({ children }: { children: ReactNode }) => <p className="calm">{children}</p>;
export function Loading({ icon, title }: { icon: IconName | ReactNode; title: ReactNode }) {
  return (
    <Face icon={icon} title={title} className="opening">
      <span className="unseen" role="status">
        Loading…
      </span>
    </Face>
  );
}
