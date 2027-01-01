import { type Driver, part } from '../driver.ts';

interface Release {
  Version?: string;
  Urgency?: string;
  Size?: number;
  Issues?: string[];
}
interface Device {
  Name?: string;
  Version?: string;
  Flags?: string[];
  Releases?: Release[];
}
const order = ['low', 'medium', 'high', 'critical'] as const;

export const fwupd: Driver = {
  id: 'fwupd',
  name: 'firmware',
  type: 'firmware',
  find: 'has fwupdmgr && ! systemd-detect-virt -q 2>/dev/null',
  list: `
[ -n "$refresh" ] && root fwupdmgr refresh --json >/dev/null 2>&1
echo; echo =updates
fwupdmgr get-updates --json
echo =end`,
  read(text) {
    const body = part(text, 'updates');
    const at = body.indexOf('{');
    if (at < 0) return { packages: [] };
    const { Devices: devices = [] } = JSON.parse(body.slice(at, body.lastIndexOf('}') + 1)) as { Devices?: Device[] };
    const ready = devices.flatMap((device) => {
      const release = device.Releases?.[0];
      return device.Name && release?.Version ? [{ device, release }] : [];
    });
    const severity = ready
      .flatMap(({ release }) => order.find((level) => level === release.Urgency) ?? [])
      .sort((a, b) => order.indexOf(b) - order.indexOf(a))[0];
    return {
      packages: ready.map(({ device, release }) => ({
        name: device.Name!,
        installed: device.Version,
        available: release.Version!,
        size: release.Size,
        security: (release.Issues?.length ?? 0) > 0 || undefined,
      })),
      download: ready.reduce((total, { release }) => total + (release.Size ?? 0), 0) || undefined,
      severity,
      reboot: ready.some(({ device }) => device.Flags?.some((flag) => /needs-(reboot|shutdown)/.test(flag))),
    };
  },
  command: 'fwupdmgr update -y --no-reboot-check',
  install: `
step 'Installing…'
root fwupdmgr update -y --no-reboot-check`,
  busy: [],
  progress: () => (line) => {
    const percent = /\b(\d+)%/.exec(line)?.[1];
    return percent ? { done: Number(percent) } : undefined;
  },
  docs: 'https://fwupd.org/',
};

const day = (seconds: string) => new Date(Number(seconds) * 1000).toISOString().slice(0, 10);

export const eeprom: Driver = {
  id: 'eeprom',
  name: 'firmware',
  type: 'firmware',
  find: 'has rpi-eeprom-update && [ -e /proc/device-tree/model ] && [ "$me" = 0 ]',
  list: `
echo; echo =told
rpi-eeprom-update
echo =end`,
  read(text) {
    const told = part(text, 'told');
    if (!/BOOTLOADER: update available/.test(told)) return { packages: [] };
    const installed = /CURRENT:.*\((\d+)\)/.exec(told)?.[1];
    const available = /LATEST:.*\((\d+)\)/.exec(told)?.[1];
    if (!available) return { packages: [] };
    return { packages: [], installed: installed && day(installed), available: day(available), reboot: true };
  },
  command: 'rpi-eeprom-update -a',
  install: `
step 'Installing…'
root rpi-eeprom-update -a`,
  undo: 'root rpi-eeprom-update -r',
  busy: [],
  docs: 'https://www.raspberrypi.com/documentation/computers/raspberry-pi.html#raspberry-pi-boot-eeprom',
};
