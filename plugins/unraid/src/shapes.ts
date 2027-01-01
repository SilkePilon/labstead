type Big = number | string | null;

export interface Info {
  info: {
    machineId?: string | null;
    os?: { hostname?: string | null; kernel?: string | null; uptime?: string | null; arch?: string | null };
    cpu?: {
      manufacturer?: string | null;
      brand?: string | null;
      threads?: number | null;
      packages?: { temp?: number[] | null } | null;
    };
    system?: {
      manufacturer?: string | null;
      model?: string | null;
      uuid?: string | null;
      virtual?: boolean | null;
    };
    baseboard?: { manufacturer?: string | null; model?: string | null };
    versions?: { core?: { unraid?: string | null; api?: string | null } };
    networkInterfaces?: Card[];
    devices?: { network?: { iface: string; mac?: string | null; virtual?: boolean | null }[] | null };
  };
}
export interface Card {
  name: string;
  macAddress?: string | null;
  virtual?: boolean | null;
  internal?: boolean | null;
  ipAddress?: string | null;
  ipv4Addresses?: { address: string }[];
  ipv6Addresses?: { address: string }[];
}
export interface Metrics {
  metrics: {
    cpu?: { percentTotal: number; cpus?: { percentTotal: number }[] } | null;
    memory?: { total: Big; available: Big; swapTotal?: Big; swapUsed?: Big } | null;
    network?: { name: string; rxSec: number; txSec: number }[] | null;
  };
  info?: Info['info'];
}
export interface Battery {
  id: string;
  name: string;
  model: string;
  status: string;
  battery: { chargeLevel: number; estimatedRuntime: number };
  power: { inputVoltage: number; loadPercentage: number; currentPower?: number | null };
}
export interface Slot {
  id: string;
  idx: number;
  name?: string | null;
  device?: string | null;
  size?: Big;
  status?: string | null;
  rotational?: boolean | null;
  temp?: number | null;
  numErrors?: Big;
  fsSize?: Big;
  fsFree?: Big;
  fsUsed?: Big;
  fsType?: string | null;
  type: string;
  color?: string | null;
  transport?: string | null;
  isSpinning?: boolean | null;
}
export interface Parity {
  status: string;
  date?: string | null;
  duration?: number | null;
  errors?: number | null;
  progress?: number | null;
}
export interface Storage {
  array: {
    state: string;
    capacity: { kilobytes: { free: string; used: string; total: string } };
    parityCheckStatus?: Parity | null;
    parities: Slot[];
    disks: Slot[];
    caches: Slot[];
    boot?: Slot | null;
  };
  shares?: Share[] | null;
}
export interface Share {
  id: string;
  name?: string | null;
  free?: Big;
  used?: Big;
  color?: string | null;
}
export interface Container {
  id: string;
  names: string[];
  image: string;
  imageId: string;
  created: number;
  ports?: { ip?: string | null; privatePort?: number | null; publicPort?: number | null; type: string }[] | null;
  labels?: Record<string, string> | null;
  state: string;
  status: string;
  hostConfig?: { networkMode: string } | null;
  isUpdateAvailable?: boolean | null;
  webUiUrl?: string | null;
}
export interface Domain {
  id: string;
  name?: string | null;
  state: string;
}
export interface Notice {
  id: string;
  title: string;
  subject: string;
  description: string;
  importance: string;
  timestamp?: string | null;
}
