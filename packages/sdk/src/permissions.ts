export const permissions = [
  'status',
  'logs',
  'pages',
  'devices',
  'requests',
  'alerts',
  'jobs',
  'propose',
  'restart',
  'updates',
  'install',
  'change',
  'machines',
  'delete',
  'shell',
  'secrets',
  'plugins',
  'access',
] as const;
export type Permission = (typeof permissions)[number];
export type ActionPermission = Exclude<Permission, 'status' | 'logs' | 'pages' | 'propose' | 'plugins' | 'access'>;
export type Rule = 'allow' | 'ask' | 'block';
