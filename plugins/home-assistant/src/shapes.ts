export interface Attributes {
  friendly_name?: string;
  device_class?: string;
  unit_of_measurement?: string;
  icon?: string;
  restored?: boolean;
  entity_id?: string[];
  [name: string]: unknown;
}
export interface State {
  s: string;
  a: Attributes;
  lc?: number;
  lu?: number;
}
export interface Change {
  '+'?: Partial<State>;
  '-'?: { a?: string[] };
}
export interface EntitiesEvent {
  a?: Record<string, State>;
  c?: Record<string, Change>;
  r?: string[];
}
export interface Entity {
  ei: string;
  pl: string;
  di?: string;
  ai?: string;
  ec?: number;
  hb?: boolean;
  en?: string;
  tk?: string;
}
export interface Device {
  id: string;
  name: string | null;
  name_by_user: string | null;
  area_id: string | null;
  entry_type: string | null;
  disabled_by: string | null;
}
export interface Area {
  area_id: string;
  name: string;
  temperature_entity_id?: string | null;
  humidity_entity_id?: string | null;
}
export interface Config {
  version: string;
  state: string;
  location_name: string;
  components: string[];
  unit_system: { temperature: string };
}
export interface Repair {
  domain: string;
  issue_domain: string | null;
  issue_id: string;
  severity: string;
  created: string;
  ignored: boolean;
  translation_key: string | null;
  translation_placeholders: Record<string, string> | null;
}
export interface Trace {
  run_id: string;
  item_id: string;
  state: string;
  script_execution: string | null;
  not_triggered?: boolean;
  timestamp: { start: string; finish: string | null };
  error?: string;
}
export interface EnergySource {
  type: string;
  name?: string;
  stat_rate?: string;
  stat_soc?: string;
  stat_energy_from?: string | null;
  stat_energy_to?: string | null;
  flow_from?: { stat_energy_from: string }[];
  flow_to?: { stat_energy_to: string }[];
  power?: { stat_rate?: string }[];
}
export interface EnergyDevice {
  stat_consumption: string;
  stat_rate?: string;
  name?: string;
  included_in_stat?: string;
}
export interface EnergyPrefs {
  energy_sources: EnergySource[];
  device_consumption: EnergyDevice[];
}
export interface Addon {
  slug: string;
  name: string;
  description?: string;
  state: string;
  version: string | null;
}
