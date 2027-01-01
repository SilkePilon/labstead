import type { OwnAccess } from './access/index.ts';
import type { OwnAudit } from './audit/index.ts';
import type { Auth } from './auth/index.ts';
import type { OwnBoards } from './boards/index.ts';
import type { Core } from './core.ts';
import type { OwnDb } from './db/index.ts';
import type { OwnApi } from './http/api.ts';
import type { OwnLive } from './live/index.ts';
import type { OwnSecrets } from './secrets/index.ts';
import type { OwnSettings } from './settings/index.ts';

export interface Foundation extends Core {
  db: OwnDb;
  secrets: OwnSecrets;
  settings: OwnSettings;
  access: OwnAccess;
  live: OwnLive;
  api: OwnApi;
  boards: OwnBoards;
  auth: Auth;
  audit: OwnAudit;
}
