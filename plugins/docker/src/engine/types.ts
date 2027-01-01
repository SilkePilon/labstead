import type { Lab } from '@labstead/sdk';

export type AnyLab = Lab<any, any, any>;
export type Labels = Record<string, string>;

export interface Port {
  IP?: string;
  PrivatePort: number;
  PublicPort?: number;
  Type: string;
}
export interface MountPoint {
  Type: string;
  Name?: string;
  Source: string;
  Destination: string;
  Driver?: string;
  Mode?: string;
  RW?: boolean;
}
export interface Endpoint {
  IPAMConfig?: Record<string, unknown> | null;
  Links?: string[] | null;
  Aliases?: string[] | null;
  MacAddress?: string;
  DriverOpts?: Record<string, string> | null;
  GwPriority?: number;
  NetworkID?: string;
  Gateway?: string;
  IPAddress?: string;
  GlobalIPv6Address?: string;
}
export interface Summary {
  Id: string;
  Names: string[] | null;
  Image: string;
  ImageID: string;
  Command?: string;
  Created: number | string;
  Ports: Port[] | null;
  Labels: Labels | null;
  State: string;
  Status: string;
  HostConfig?: { NetworkMode?: string };
  NetworkSettings?: { Networks?: Record<string, Endpoint> };
  Mounts?: MountPoint[] | null;
}
export interface Health {
  Status: string;
  FailingStreak?: number;
  Log?: { Start: string; End: string; ExitCode: number; Output: string }[] | null;
}
export interface ContainerState {
  Status: string;
  Running: boolean;
  Paused: boolean;
  Restarting: boolean;
  OOMKilled: boolean;
  Dead: boolean;
  ExitCode: number;
  Error: string;
  StartedAt: string;
  FinishedAt: string;
  Health?: Health;
}
export interface Healthcheck {
  Test?: string[];
  Interval?: number;
  Timeout?: number;
  Retries?: number;
  StartPeriod?: number;
  StartInterval?: number;
}
export interface ContainerConfig {
  Hostname?: string;
  Domainname?: string;
  User?: string;
  Env?: string[] | null;
  Cmd?: string[] | null;
  Entrypoint?: string[] | string | null;
  Image: string;
  Labels?: Labels | null;
  Healthcheck?: Healthcheck;
  Tty?: boolean;
  OpenStdin?: boolean;
  ExposedPorts?: Record<string, object> | null;
  Volumes?: Record<string, object> | null;
  WorkingDir?: string;
  StopSignal?: string;
  StopTimeout?: number;
  MacAddress?: string;
  [key: string]: unknown;
}
export interface Binding {
  HostIp?: string;
  HostPort?: string;
}
export interface HostConfig {
  Binds?: string[] | null;
  Mounts?: { Type: string; Source?: string; Target: string; ReadOnly?: boolean; [key: string]: unknown }[] | null;
  NetworkMode?: string;
  PortBindings?: Record<string, Binding[] | null> | null;
  RestartPolicy?: { Name: string; MaximumRetryCount?: number };
  AutoRemove?: boolean;
  Memory?: number;
  MemoryReservation?: number;
  MemorySwap?: number;
  NanoCpus?: number;
  CpuQuota?: number;
  CpuPeriod?: number;
  Devices?: { PathOnHost: string; PathInContainer: string; CgroupPermissions: string }[] | null;
  DeviceRequests?: { Driver: string; Count: number; DeviceIDs?: string[] | null; Capabilities?: string[][] }[] | null;
  Privileged?: boolean;
  VolumesFrom?: string[] | null;
  LogConfig?: { Type: string; Config?: Record<string, string> };
  Tmpfs?: Record<string, string> | null;
  PidMode?: string;
  IpcMode?: string;
  [key: string]: unknown;
}
export interface Inspect {
  Id: string;
  ProcessLabel?: string;
  Created: string;
  Name: string;
  Image: string;
  RestartCount: number;
  State: ContainerState;
  Config: ContainerConfig;
  HostConfig: HostConfig;
  Mounts: MountPoint[] | null;
  NetworkSettings: { Networks: Record<string, Endpoint> | null; Ports?: Record<string, Binding[] | null> | null };
}
export interface Info {
  ID?: string;
  Name: string;
  ServerVersion?: string;
  OperatingSystem?: string;
  OSVersion?: string;
  OSType?: string;
  Architecture?: string;
  KernelVersion?: string;
  NCPU: number;
  MemTotal: number;
  MemoryLimit?: boolean;
  CgroupVersion?: string;
  DockerRootDir?: string;
  SecurityOptions?: string[] | null;
  SystemTime?: string;
  Runtimes?: Record<string, unknown>;
  Swarm?: { NodeID?: string; NodeAddr?: string; LocalNodeState?: string; ControlAvailable?: boolean };
}
export interface Version {
  Version: string;
  ApiVersion: string;
  MinAPIVersion?: string;
  Os?: string;
  Arch?: string;
  KernelVersion?: string;
  Platform?: { Name?: string };
  Components?: { Name: string; Version: string }[];
}
export interface ImageSummary {
  Id: string;
  RepoTags: string[] | null;
  RepoDigests: string[] | null;
  Created: number;
  Size: number;
  SharedSize?: number;
  Labels: Labels | null;
  Containers?: number;
}
export interface ImageDetails {
  Id: string;
  RepoTags: string[] | null;
  RepoDigests: string[] | null;
  Created?: string;
  Architecture: string;
  Variant?: string;
  Os: string;
  Size: number;
  Config: Partial<ContainerConfig> | null;
}
export interface Volume {
  Name: string;
  Driver: string;
  Mountpoint: string;
  CreatedAt?: string;
  Labels: Labels | null;
  Options: Record<string, string> | null;
  Scope?: string;
  UsageData?: { Size: number; RefCount: number } | null;
}
export interface Network {
  Id: string;
  Name: string;
  Driver: string;
  Internal?: boolean;
  Scope?: string;
  Labels?: Labels | null;
  IPAM?: { Config?: { Subnet?: string; Gateway?: string }[] | null };
  Containers?: Record<string, { Name: string; IPv4Address?: string }> | null;
}
export interface Message {
  Type?: string;
  Action?: string;
  status?: string;
  id?: string;
  from?: string;
  Actor?: { ID?: string; Attributes?: Labels };
  time: number;
  timeNano?: number;
}
export interface Stats {
  read: string;
  name?: string;
  cpu_stats?: CpuStats;
  precpu_stats?: CpuStats;
  preread?: string;
  memory_stats?: { usage?: number; limit?: number; stats?: Record<string, number> };
}
export interface CpuStats {
  cpu_usage?: { total_usage?: number };
  system_cpu_usage?: number;
  online_cpus?: number;
}
