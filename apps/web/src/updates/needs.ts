import type { Grade, UpdateNeed } from '@labstead/protocol';
import type { IconName } from '../ui/icon';

export const needs: Record<UpdateNeed, { icon: IconName; name: string; short?: string; tone: Grade | 'tint' }> = {
  outage: { icon: 'failed', name: 'Caused an outage', tone: 'stop' },
  build: { icon: 'cpu', name: 'No compatible build', tone: 'stop' },
  git: { icon: 'branch', name: 'Git not connected', tone: 'look' },
  retired: { icon: 'retired', name: 'Image no longer maintained', short: 'Unmaintained image', tone: 'stop' },
  breaking: { icon: 'alert', name: 'Breaking changes', tone: 'look' },
  rights: { icon: 'userkey', name: 'Permission changes', tone: 'look' },
  sessions: { icon: 'terminal', name: 'Interrupts sessions', tone: 'look' },
  config: { icon: 'sliders', name: 'Configuration changes', tone: 'look' },
  files: { icon: 'fileedit', name: 'File changes required', tone: 'look' },
  data: { icon: 'move', name: 'Data migration', tone: 'look' },
  oneway: { icon: 'undo', name: 'No rollback', tone: 'look' },
  reboot: { icon: 'reboot', name: 'Reboot required', tone: 'look' },
  security: { icon: 'shield', name: 'Security fix', tone: 'tint' },
  restart: { icon: 'restart', name: 'App restart', tone: 'ok' },
};
