export interface Info {
  model: string;
  serial: string;
  ram: number;
  temperature?: number;
  uptime: number;
  time: string;
  version_string: string;
}
export interface Hardware {
  cpu_vendor?: string;
  cpu_family?: string;
  cpu_series?: string;
}
export interface Network {
  hostname: string;
  interfaces: {
    id: string;
    mac?: string;
    type?: string;
    ip?: { address: string }[];
    ipv6?: { address: string; scope?: string }[];
  }[];
}
export interface Utilization {
  cpu?: { user_load?: number; system_load?: number; other_load?: number; '1min_load'?: number };
  memory?: {
    total_real?: number;
    avail_real?: number;
    buffer?: number;
    cached?: number;
    total_swap?: number;
    avail_swap?: number;
  };
  network?: { device: string; rx: number; tx: number }[];
}
export interface Progress {
  percent?: string | number;
  step?: string;
}
interface Space {
  id: string;
  num_id: number;
  status: string;
  summary_status?: string;
  space_status?: { summary_status?: string; show_danger?: boolean; show_attention?: boolean; detail?: string };
  progress?: Progress;
  device_type?: string;
  pool_path?: string;
  deploy_path?: string;
}
export interface Pool extends Space {
  size: { total: string };
  disks: string[];
  spares?: { id: string }[];
  raidType?: string;
  scrubbingStatus?: string;
  last_done_time?: number;
  data_scrubbing?: { can_do_manual?: boolean };
  can_do?: { data_scrubbing?: boolean };
}
export interface Volume extends Space {
  size: { total: string; used: string };
  vol_path: string;
  is_locked?: boolean;
}
export interface Disk {
  id: string;
  name: string;
  longName?: string;
  device: string;
  model?: string;
  vendor?: string;
  serial?: string;
  size_total?: string;
  temp?: number;
  status?: string;
  overview_status?: string;
  smart_status?: string;
  smart_testing?: boolean;
  smart_test_support?: boolean;
  isSsd?: boolean;
  unc?: number;
  remain_life?: number | { value: number; trustable?: boolean };
  below_remain_life_thr?: boolean;
  exceed_bad_sector_thr?: boolean;
  used_by?: string;
}
export interface Storage {
  disks: Disk[];
  storagePools: Pool[];
  volumes: Volume[];
}
export interface Share {
  name: string;
  uuid: string;
  vol_path: string;
  is_usb_share?: boolean;
  quota_value?: number;
  share_quota_used?: number;
}
export interface Plan {
  data_scrubbing?: { tasks: { next_run_time?: number; status: string; target: string[] }[] };
}
export interface Smart {
  items: { id: number; task_name: string; enabled: boolean; next_trigger_time?: string }[];
}
export interface Task {
  id: number;
  name: string;
  type: string;
  action: string;
  enable: boolean;
  can_run: boolean;
  real_owner: string;
  next_trigger_time?: string;
}
export interface Ran {
  exit_code: number;
  exit_type: string;
  start_time: string;
  stop_time: string;
}
export interface Upgrade {
  available: boolean;
  version?: string;
  reboot?: string;
  type?: string;
  version_details?: { isSecurityVersion?: boolean };
}
export interface Package {
  id: string;
  name: string;
  version: string;
  additional?: {
    status?: string;
    startable?: boolean | null;
    install_type?: string;
    beta?: boolean;
    description?: string;
    dsm_apps?: string;
  };
}
export interface Offer {
  id: string;
  version: string;
  beta?: boolean;
  type?: number;
  changelog?: string;
  link?: string;
  md5?: string;
  size?: number;
  is_security_version?: boolean;
  qupgrade?: boolean;
  silent_upgrade?: boolean;
}
export interface LogEntry {
  time: string;
  level: string;
  descr: string;
  who: string;
}
export interface Battery {
  enable: boolean;
  status: string;
  charge?: number;
  runtime?: number;
  manufacture?: string;
  model?: string;
}
