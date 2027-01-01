import type { ActionInfo } from '../kind.ts';
import type { ActionPermission } from '../permissions.ts';

type Usual = (permission: ActionPermission) => ActionInfo;

export const start: Usual = (permission) => ({
  name: 'Start',
  icon: 'play',
  permission,
  busy: 'Starting…',
  done: 'Started',
});
export const stop: Usual = (permission) => ({
  name: 'Stop',
  icon: 'stop',
  permission,
  confirm: 'Stop {name}?',
  busy: 'Stopping…',
  done: 'Stopped',
});
export const restart: Usual = (permission) => ({
  name: 'Restart',
  icon: 'restart',
  permission,
  confirm: 'Restart {name}?',
  busy: 'Restarting…',
  done: 'Restarted',
});
export const pause: Usual = (permission) => ({
  name: 'Pause',
  icon: 'pause',
  permission,
  busy: 'Pausing…',
  done: 'Paused',
});
export const resume: Usual = (permission) => ({
  name: 'Resume',
  icon: 'play',
  permission,
  busy: 'Resuming…',
  done: 'Resumed',
});
