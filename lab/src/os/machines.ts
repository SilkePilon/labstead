type Machine = { name: string; port: number; pending: string };

const apt = 'apt-get update -qq && apt list --upgradable 2>/dev/null | grep -c upgradable';
const dnf = "dnf -q check-update | grep -cE '^[a-zA-Z0-9].*[.](x86_64|noarch)'";
const zypper = "zypper --non-interactive list-updates | grep -c '^v'";

export const machines: Machine[] = [
  { name: 'debian-12', port: 22201, pending: apt },
  { name: 'debian-13', port: 22202, pending: apt },
  { name: 'ubuntu-24.04', port: 22203, pending: apt },
  { name: 'ubuntu-26.04', port: 22204, pending: apt },
  { name: 'fedora-44', port: 22205, pending: dnf },
  { name: 'rocky-9', port: 22206, pending: dnf },
  { name: 'alma-10', port: 22207, pending: dnf },
  { name: 'arch', port: 22208, pending: 'pacman -Sy >/dev/null && pacman -Qu | wc -l' },
  { name: 'alpine', port: 22209, pending: 'apk update -q && apk list --upgradable 2>/dev/null | wc -l' },
  { name: 'opensuse-leap', port: 22210, pending: zypper },
  { name: 'opensuse-tumbleweed', port: 22211, pending: zypper },
];

export function chooseMachines(names: string[]): Machine[] {
  const unknown = names.filter((name) => !machines.some((machine) => machine.name === name));
  if (unknown.length > 0)
    throw new Error(
      `Unknown machine ${unknown.join(', ')}. Choose from ${machines.map((machine) => machine.name).join(', ')}`,
    );
  return names.length === 0 ? machines : machines.filter((machine) => names.includes(machine.name));
}

export type { Machine };
