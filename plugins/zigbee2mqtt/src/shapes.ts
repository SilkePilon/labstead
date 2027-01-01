export interface Expose {
  type: string;
  name?: string;
  property?: string;
  unit?: string;
  category?: string;
  value_on?: unknown;
  features?: Expose[];
}
export interface ZigbeeDevice {
  ieee_address: string;
  type: string;
  friendly_name: string;
  disabled: boolean;
  model_id?: string;
  manufacturer?: string;
  software_build_id?: string;
  definition?: { model: string; vendor: string; exposes: Expose[]; supports_ota?: boolean } | null;
}
export interface BridgeInfo {
  version: string;
  coordinator?: { ieee_address?: string };
  permit_join: boolean;
  permit_join_end?: number | null;
}
export interface FirmwareState {
  state: 'idle' | 'available' | 'updating' | 'scheduled';
  installed_version?: number | string | null;
  latest_version?: number | string | null;
  latest_release_notes?: string | null;
  progress?: number;
  remaining?: number;
}
export type Values = Record<string, unknown> & { update?: FirmwareState; linkquality?: number; last_seen?: unknown };
export interface Reply {
  status: 'ok' | 'error';
  error?: string;
  transaction?: string;
}
