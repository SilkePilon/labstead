export interface Moment {
  $date: number;
}
export interface SystemInfo {
  version: string;
  hostname: string;
  physmem: number;
  model: string;
  cores: number;
  loadavg: number[];
  system_product: string | null;
  system_manufacturer: string | null;
  boottime: Moment;
}
export interface Interface {
  name: string;
  type: string;
  state: {
    link_address?: string;
    hardware_link_address?: string;
    permanent_link_address?: string | null;
    aliases: { type: string; address: string }[];
  };
}
export interface Realtime {
  cpu: Record<string, { usage: number; temp: number | null }>;
  memory: { arc_size: number; physical_memory_total: number; physical_memory_available: number };
  interfaces: Record<string, { received_bytes_rate: number; sent_bytes_rate: number }>;
}
export interface Vdev {
  name: string;
  type: string;
  status: string;
  disk?: string | null;
  stats: { read_errors: number; write_errors: number; checksum_errors: number };
  children: Vdev[];
}
export interface Scan {
  function: 'SCRUB' | 'RESILVER' | null;
  state: 'SCANNING' | 'FINISHED' | 'CANCELED' | null;
  start_time: Moment | null;
  end_time: Moment | null;
  percentage: number | null;
  errors: number | null;
}
export interface Pool {
  id: number;
  name: string;
  status: string;
  healthy: boolean;
  status_detail: string | null;
  size: number | null;
  allocated: number | null;
  scan: Scan | null;
  topology: Record<string, Vdev[]> | null;
}
interface Property {
  parsed: number | string | null;
}
export interface Dataset {
  id: string;
  name: string;
  pool: string;
  type: 'FILESYSTEM' | 'VOLUME';
  locked?: boolean;
  mountpoint: string | null;
  used: Property;
  available: Property;
  quota?: Property;
  refquota?: Property;
  volsize?: Property;
}
export interface Disk {
  identifier: string;
  name: string;
  serial: string;
  size: number | null;
  model: string | null;
  type: string | null;
  bus: string;
  pool: string | null;
}
export interface App {
  id: string;
  name: string;
  state: 'CRASHED' | 'DEPLOYING' | 'RUNNING' | 'STOPPED' | 'STOPPING';
  upgrade_available: boolean;
  image_updates_available: boolean;
  latest_version: string | null;
  custom_app: boolean;
  human_version: string;
  version: string;
  metadata: { name?: string; description?: string; app_version?: string; categories?: string[]; title?: string };
  active_workloads: {
    used_ports: { container_port: number; protocol: string; host_ports: { host_port: number; host_ip: string }[] }[];
    container_details: { id: string; service_name: string; image: string; state: string }[];
  };
  portals: Record<string, string>;
}
export interface AppStats {
  app_name: string;
  cpu_usage: number;
  memory: number;
}
export interface Vm {
  id: number;
  name: string;
  description: string;
  vcpus: number;
  cores: number;
  threads: number;
  memory: number;
  autostart: boolean;
  uuid: string | null;
  devices: { attributes: { dtype?: string; mac?: string } }[];
  status: { state: string };
}
export interface Cron {
  minute: string;
  hour: string;
  dom: string;
  month: string;
  dow: string;
}
export interface CronJob {
  id: number;
  enabled: boolean;
  command: string;
  description: string;
  schedule: Cron;
}
export interface ScrubTask {
  id: number;
  pool_name: string;
  enabled: boolean;
  schedule: Cron;
}
export interface Job {
  id: number;
  method: string;
  arguments: unknown[];
  state: 'RUNNING' | 'WAITING' | 'SUCCESS' | 'FAILED' | 'ABORTED';
  error: string | null;
  logs_excerpt?: string | null;
  progress: { percent: number | null; description: string | null };
  time_started: Moment | null;
  time_finished: Moment | null;
}
export interface Alert {
  uuid: string;
  klass: string;
  level: string;
  dismissed: boolean;
  formatted: string | null;
  text: string;
  datetime: Moment;
}
export interface UpdateStatus {
  code: 'NORMAL' | 'ERROR';
  status: {
    new_version: {
      version: string;
      release_notes_url: string | null;
      manifest: { filesize?: number; date?: string };
    } | null;
  } | null;
  error: { reason: string } | null;
}
