import * as Menu from '@radix-ui/react-dropdown-menu';
import type { ReactElement } from 'react';
import { saveSettings, useMay, useSettings } from '../live/hooks';
import { signOut, useInside } from '../live/session';
import { openView } from '../state/ui';
import { Icon, type IconName } from '../ui/icon';
import { startEditing } from './Board';

const ignore = () => {};
export default function MeMenu({ trigger }: { trigger: ReactElement }) {
  const { name, assistant } = useSettings();
  const sites = useInside((boot) => boot.sites, null) ?? [];
  const site = useInside((boot) => boot.site, '');
  const pages = useMay('pages');
  const access = useMay('access');
  const plugins = useMay('plugins');
  const install = useMay('install');
  const row = (icon: IconName, label: string, run: () => void) => (
    <Menu.Item className="menu-item" onSelect={run}>
      <Icon name={icon} /> {label}
    </Menu.Item>
  );
  return (
    <Menu.Root modal={false} defaultOpen>
      <Menu.Trigger asChild>{trigger}</Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="menu" side="top" align="end" sideOffset={14} collisionPadding={12}>
          {sites.length > 1 ? (
            <Menu.RadioGroup value={site} aria-label="Site">
              {sites.map((one) => (
                <Menu.RadioItem key={one.id} className="menu-item" value={one.id} disabled={!one.online}>
                  <Icon name="home" /> <span className="cut">{one.name}</span>{' '}
                  <span className="state">{one.id === site ? <Icon name="check" /> : one.online ? '' : 'Offline'}</span>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          ) : (
            <Menu.Label className="menu-name cut">{name}</Menu.Label>
          )}
          <Menu.Separator className="menu-rule" />
          {access && row('settings', 'Settings', () => openView({ name: 'settings' }))}
          {pages && row('arrange', 'Edit page', () => startEditing())}
          {access && row('people', 'Users and access', () => openView({ name: 'access' }))}
          {access && row('history', 'Log', () => openView({ name: 'log' }))}
          {plugins && row('puzzle', 'Plugins', () => openView({ name: 'plugins' }))}
          {install && row('package', 'Install app', () => openView({ name: 'store' }))}
          {access && (
            <>
              <Menu.Separator className="menu-rule" />
              <Menu.CheckboxItem
                className="menu-item"
                checked={assistant.on}
                onCheckedChange={(on) => void saveSettings({ assistant: { on } }).catch(ignore)}
                onSelect={(event) => event.preventDefault()}
              >
                <Icon name="ai" /> Assistant <span className="state">{assistant.on ? 'On' : 'Off'}</span>
              </Menu.CheckboxItem>
            </>
          )}
          <Menu.Separator className="menu-rule" />
          {row('user', 'Account', () => openView({ name: 'account' }))}
          {row('leave', 'Sign out', () => void signOut().catch(ignore))}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  );
}
