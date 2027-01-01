import type { ReactNode } from 'react';
import { Icon } from '../ui/icon';

export const Locked = ({ children }: { children: ReactNode }) => (
  <p className="locked">
    <Icon name="lock" size={16} />
    <span>{children}</span>
  </p>
);
