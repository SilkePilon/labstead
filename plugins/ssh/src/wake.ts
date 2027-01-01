import type { Lab } from '@labstead/sdk';
import { machine } from '@labstead/sdk';
import { quote } from './quote.ts';

export function magicPacket(mac: string): Uint8Array {
  const bytes = mac.split(/[:-]/).map((part) => Number.parseInt(part, 16));
  if (bytes.length !== 6 || bytes.some((byte) => Number.isNaN(byte))) throw new Error(`${mac} is not a MAC address`);
  const packet = new Uint8Array(102).fill(255);
  for (let at = 6; at < packet.length; at++) packet[at] = bytes[at % 6]!;
  return packet;
}

const python = `import socket,sys
s=socket.socket(socket.AF_INET,socket.SOCK_DGRAM);s.setsockopt(socket.SOL_SOCKET,socket.SO_BROADCAST,1)
for m in sys.argv[1:]:s.sendto(b"\\xff"*6+bytes.fromhex(m.replace(":",""))*16,("255.255.255.255",9))`;
const perl = `use Socket; socket(S,PF_INET,SOCK_DGRAM,17); setsockopt(S,SOL_SOCKET,SO_BROADCAST,1);
for (@ARGV) { my $m=$_; $m=~s/://g; send(S,("\\xff"x6).(pack("H12",$m)x16),0,sockaddr_in(9,INADDR_BROADCAST)); }`;

const fromNeighbor = (macs: string[]) => {
  const list = macs.map(quote).join(' ');
  return `if command -v python3 >/dev/null 2>&1; then python3 -c ${quote(python)} ${list}
elif command -v perl >/dev/null 2>&1; then perl -e ${quote(perl)} ${list}
elif command -v wakeonlan >/dev/null 2>&1; then wakeonlan ${list}
elif command -v ether-wake >/dev/null 2>&1; then for mac in ${list}; do ether-wake -b "$mac"; done
else exit 1; fi`;
};

const network = (address: string) => /^(\d+\.\d+\.\d+)\.\d+$/.exec(address)?.[1];

export async function wake(
  lab: Pick<Lab, 'udp' | 'items' | 'run' | 'log'>,
  macs: string[],
  ips: string[],
): Promise<void> {
  const targets = ['255.255.255.255', ...new Set(ips.flatMap((ip) => (network(ip) ? [`${network(ip)}.255`] : [])))];
  for (const mac of macs)
    for (const target of targets)
      await lab.udp(`${target}:9`, magicPacket(mac), { replies: 0 }).catch((error: Error) => lab.log(error.message));
  const near = new Set(ips.flatMap((ip) => network(ip) ?? []));
  const neighbors = (await lab.items(machine, { can: 'run' })).filter(
    (one) => one.state === 'online' && one.ips?.some((ip) => near.has(network(ip) ?? '')),
  );
  for (const neighbor of neighbors.slice(0, 3)) {
    const sent = await lab.run(neighbor.id, fromNeighbor(macs), { timeout: '10s' }).catch(() => undefined);
    if (sent?.code === 0) return;
  }
}
