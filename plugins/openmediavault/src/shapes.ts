type Big = string | number;

export interface Information {
  ts: number;
  hostname: string;
  version?: string;
  cpuModelName?: string;
  cpuUtilization?: number;
  cpuBusyTicks?: number;
  cpuTotalTicks?: number;
  cpuCores?: Big;
  memTotal?: Big;
  memUsed?: Big;
  memAvailable?: Big;
  kernel?: string;
  uptime?: number;
  loadAverage?: Record<string, number>;
  rebootRequired?: boolean;
}
export interface Card {
  devicename: string;
  type?: string;
  address?: string;
  address6?: string;
  ether?: string;
  stats?: { rx_bytes?: Big; tx_bytes?: Big } | [];
}
export interface Filesystem {
  devicefile: string;
  canonicaldevicefile?: string;
  parentdevicefile?: string;
  devicefiles?: string[];
  uuid?: string;
  label?: string;
  type: string;
  mounted?: boolean;
  mountpoint?: string;
  used?: string;
  available?: Big;
  size?: Big;
  percentage?: number;
  comment?: string;
  hasmultipledevices?: boolean;
  status?: number;
}
export interface Disk {
  devicename: string;
  canonicaldevicefile?: string;
  devicefile: string;
  devicelinks?: string[];
  model?: string;
  vendor?: string;
  serialnumber?: string;
  size?: Big;
  temperature?: Big;
  overallstatus?: string | false;
}
export interface Raid {
  name: string;
  devicefile: string;
  uuid?: string;
  level: string;
  numdevices: number;
  devices: string[];
  size: Big;
  state: string;
  syncaction?: string;
}
export interface Share {
  uuid: string;
  name: string;
  comment?: string;
  device?: string;
  mntent?: { devicefile?: string; dir?: string };
  absdirpath?: string;
}
export interface Service {
  name: string;
  title: string;
  enabled: boolean;
  running: boolean;
}
export interface Package {
  name: string;
  oldversion?: string;
  version: string;
  repository?: string;
  size?: Big;
}
export interface Cron {
  uuid: string;
  enable: boolean;
  execution: string;
  comment: string;
  type: string;
  minute: string;
  hour: string;
  dayofmonth: string;
  month: string;
  dayofweek: string;
  everynminute?: boolean;
  everynhour?: boolean;
  everyndayofmonth?: boolean;
  command: string;
}
export interface SmartJob {
  uuid: string;
  enable: boolean;
  type: string;
  model?: string;
  devicefile?: string;
  hour: string;
  dayofmonth: string;
  month: string;
  dayofweek: string;
}
