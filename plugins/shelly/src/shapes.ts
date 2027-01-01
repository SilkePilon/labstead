export interface Identity {
  gen?: number;
  name?: string | null;
  mac: string;
  model?: string;
  app?: string;
  ver?: string;
  type?: string;
  fw?: string;
}
export type Values = Record<string, any>;
export interface Output {
  key: string;
  name: string;
  type: 'light' | 'plug';
  on: boolean;
  level?: number;
  temperature?: number;
  color?: string;
  modes?: ('temperature' | 'color')[];
}
export interface Meter {
  key: string;
  name: string;
  power: number;
  energy?: number;
  isMain?: boolean;
}
export interface Measure {
  key: string;
  type: 'temperature' | 'humidity' | 'motion' | 'door' | 'water' | 'smoke';
  value?: number;
  unit?: string;
  active?: boolean;
}
export interface Reading {
  outputs: Output[];
  meters: Meter[];
  measures: Measure[];
  battery?: number;
  available?: string;
  rssi?: number;
  isCable?: boolean;
}
export interface Wanted {
  on?: boolean;
  level?: number;
  temperature?: number;
  color?: string;
}
