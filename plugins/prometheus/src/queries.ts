const WORKING = 'mode=~"idle|iowait"';
const NO_CARD =
  'device!~"lo|veth.*|br-.*|docker.*|cni.*|flannel.*|cali.*|cilium.*|lxc.*|virbr.*|tap.*|fw.*|tun.*|wg.*|tailscale.*|podman.*"';
const NO_DISK = 'fstype!~"tmpfs|ramfs|overlay|squashfs|devtmpfs|nfs.*|cifs|smb.*|fuse.*|9p|iso9660|autofs|ceph"';
const PROCESSOR = 'chip_name=~"coretemp|k10temp|zenpower|cpu_thermal|cpu-thermal|soc_thermal|scpi_sensors"';

export const shortWindow = '2m';
export const longWindow = '5m';

const only = (selector: string, labels: string) => [selector, labels].filter(Boolean).join(',');

export const live = '{__name__=~"node_load1|node_memory_(MemTotal|MemAvailable|SwapTotal|SwapFree)_bytes"}';
export const known = 'last_over_time(node_uname_info[1d])';
export const about = '{__name__=~"node_boot_time_seconds|node_os_info|node_dmi_info"}';
export const threads = 'count by (job, instance) (node_cpu_seconds_total{mode="idle"})';
export const space = `{__name__=~"node_filesystem_(size|avail)_bytes",${NO_DISK}}`;

const sumOf = (metric: string, window: string, own: string) =>
  `sum by (job, instance) (rate(${metric}{${only(NO_CARD, own)}}[${window}]))`;

export const measures: Record<string, (own: string, window: string) => string> = {
  cpu: (own, window) =>
    `100 * (1 - sum by (job, instance) (rate(node_cpu_seconds_total{${only(WORKING, own)}}[${window}])) / count by (job, instance) (node_cpu_seconds_total{${only('mode="idle"', own)}}))`,
  load: (own) => `node_load1{${own}}`,
  memoryUsed: (own) => `node_memory_MemTotal_bytes{${own}} - node_memory_MemAvailable_bytes{${own}}`,
  swapUsed: (own) => `node_memory_SwapTotal_bytes{${own}} - node_memory_SwapFree_bytes{${own}}`,
  download: (own, window) => sumOf('node_network_receive_bytes_total', window, own),
  upload: (own, window) => sumOf('node_network_transmit_bytes_total', window, own),
  temperature: (own) =>
    `max by (job, instance) (node_hwmon_temp_celsius{${own}} * on (job, instance, chip) group_left (chip_name) node_hwmon_chip_names{${only(PROCESSOR, own)}})`,
  diskUsed: (own) =>
    `sum by (job, instance) (max by (job, instance, device) (node_filesystem_size_bytes{${only(NO_DISK, own)}} - node_filesystem_avail_bytes{${only(NO_DISK, own)}}))`,
};

const quoted = (text: string) => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('\n', '\\n')}"`;
export const ownLabels = (job: string, instance: string) => `job=${quoted(job)},instance=${quoted(instance)}`;

const exporters = [
  'nut_(ups_info|ups_status|status|load|battery_charge|battery_runtime_seconds|input_volts|input_voltage_volts|real_power_watts|real_power_nominal_watts)',
  'network_ups_tools_(device_info|ups_status|ups_load|battery_charge|battery_runtime|input_voltage|ups_realpower|ups_realpower_nominal)',
  'apcupsd_(info|ups_load_percent|battery_charge_percent|battery_time_left_seconds|line_volts|nominal_power_watts)',
];
export const upsLive = `{__name__=~"${exporters.join('|')}"}`;
export const upsSeen = [
  ...['nut_ups_info', 'network_ups_tools_device_info', 'apcupsd_info'],
  ...['nut_battery_charge', 'network_ups_tools_battery_charge', 'apcupsd_battery_charge_percent'],
]
  .map((name) => `last_over_time(${name}[1d])`)
  .join(' or ');

const mean = (metric: string, own: string, window: string) => `avg_over_time(${metric}{${own}}[${window}])`;
const last = (metric: string, own: string, window: string) => `last_over_time(${metric}{${own}}[${window}])`;
const anyOf = (...queries: string[]) => `max(${queries.join(' or ')})`;
export const upsMeasures: Record<string, (own: string, window: string) => string> = {
  charge: (own, window) =>
    anyOf(
      `100 * ${mean('nut_battery_charge', own, window)}`,
      mean('network_ups_tools_battery_charge', own, window),
      mean('apcupsd_battery_charge_percent', own, window),
    ),
  load: (own, window) =>
    anyOf(
      `100 * ${mean('nut_load', own, window)}`,
      mean('network_ups_tools_ups_load', own, window),
      mean('apcupsd_ups_load_percent', own, window),
    ),
  power: (own, window) =>
    anyOf(
      mean('nut_real_power_watts', own, window),
      `${mean('nut_load', own, window)} * ${last('nut_real_power_nominal_watts', own, window)}`,
      mean('network_ups_tools_ups_realpower', own, window),
      `${mean('network_ups_tools_ups_load', own, window)} * ${last('network_ups_tools_ups_realpower_nominal', own, window)} / 100`,
      `${mean('apcupsd_ups_load_percent', own, window)} * ${last('apcupsd_nominal_power_watts', own, window)} / 100`,
    ),
};
export const upsLabels = ({ job = '', instance = '', ups = '' }: Record<string, string>) =>
  `${ownLabels(job, instance)},ups=${quoted(ups)}`;
export const onBattery = (own: string, window?: string) => {
  const pick = (metric: string, labels: string) => {
    const series = `${metric}{${only(labels, own)}}`;
    return window ? `max_over_time(${series}[${window}])` : series;
  };
  const any = [
    pick('nut_ups_status', 'status="OB"'),
    pick('network_ups_tools_ups_status', 'flag="OB"'),
    `clamp_max(${pick('apcupsd_battery_time_on_seconds', '')}, 1)`,
  ];
  return `max by (job, instance, ups) (${any.join(' or ')})`;
};
