import type { Inspect } from '../engine/types.ts';

const readFlag = (words: string[], flag: string): string[] =>
  words.flatMap((word, index) =>
    word === flag ? [words[index + 1] ?? ''] : word.startsWith(`${flag}=`) ? [word.slice(flag.length + 1)] : [],
  );

export function withCommand(details: Inspect, command: string[]): { details: Inspect; mac?: string } {
  const [network, options = ''] = (readFlag(command, '--network')[0] ?? readFlag(command, '--net')[0] ?? '').split(':');
  const inside = Object.fromEntries(
    options.split(',').map((option) => option.split('=') as [string, string | undefined]),
  );
  const ip = readFlag(command, '--ip')[0] ?? inside.ip;
  const mac = readFlag(command, '--mac-address')[0] ?? inside.mac;
  const logs = readFlag(command, '--log-opt').map((option) => option.split('=') as [string, string]);
  const { Networks } = details.NetworkSettings;
  const main = network && Networks?.[network] ? network : Object.keys(Networks ?? {})[0];
  const { Umask, ...host } = details.HostConfig;
  return {
    details: {
      ...details,
      HostConfig: {
        ...host,
        ...(Umask ? { Umask } : {}),
        ...(logs.length > 0 && host.LogConfig
          ? { LogConfig: { ...host.LogConfig, Config: Object.fromEntries(logs) } }
          : {}),
      },
      NetworkSettings: {
        ...details.NetworkSettings,
        Networks: Object.fromEntries(
          Object.entries(Networks ?? {}).map(([name, endpoint]) => [
            name,
            ip && name === main ? { ...endpoint, IPAMConfig: { IPv4Address: ip } } : endpoint,
          ]),
        ),
      },
    },
    ...(mac ? { mac } : {}),
  };
}
