export const appStates = {
  running: ['Running', 'ok'],
  starting: ['Starting', 'busy'],
  stopped: ['Stopped', 'off'],
  down: ['Down', 'bad'],
} as const;

export const machineStates = {
  online: ['Online', 'ok'],
  starting: ['Starting', 'busy'],
  stopped: ['Stopped', 'off'],
  offline: ['Offline', 'bad'],
} as const;

export const deviceStates = {
  online: ['Online', 'ok'],
  offline: ['Offline', 'off'],
  blocked: ['Blocked', 'look'],
} as const;

export const reachableStates = {
  online: ['Online', 'ok'],
  offline: ['Offline', 'bad'],
} as const;

export const jobStates = {
  scheduled: ['Scheduled', 'off'],
  running: ['Running', 'busy'],
  succeeded: ['Succeeded', 'ok'],
  failed: ['Failed', 'bad'],
} as const;

export const healthStates = {
  healthy: ['Healthy', 'ok'],
  rebuilding: ['Rebuilding', 'busy'],
  degraded: ['Degraded', 'look'],
  failed: ['Failed', 'bad'],
} as const;

export const syncStates = {
  synced: ['Synced', 'ok'],
  syncing: ['Syncing', 'busy'],
  outOfSync: ['Out of sync', 'look'],
} as const;

export const approvalStates = {
  pending: ['Pending approval', 'look'],
  approved: ['Approved', 'ok'],
  declined: ['Declined', 'off'],
} as const;

export const updateStates = {
  review: ['Review required', 'look'],
  ready: ['Ready to install', 'ok'],
  scheduled: ['Scheduled', 'off'],
  installing: ['Installing', 'busy'],
  installed: ['Installed', 'ok'],
  failed: ['Failed', 'bad'],
  rollingBack: ['Rolling back', 'busy'],
  rolledBack: ['Rolled back', 'off'],
  blocked: ['Blocked', 'bad'],
  skipped: ['Skipped', 'off'],
} as const;

export const todoStates = {
  open: ['Open', 'off'],
  overdue: ['Overdue', 'look'],
  completed: ['Completed', 'ok'],
} as const;
