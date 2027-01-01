export interface Place {
  host: string;
  path?: string;
}

const CALL =
  /(!\s*)?\b(Host|HostHeader|HostRegexp|HostSNI|HostSNIRegexp|PathPrefix|Path)\(([^)]*(?:\([^)]*\)[^)]*)*)\)/g;
const QUOTED = /`([^`]*)`|"([^"]*)"/g;

const plainOf = (pattern: string): string | undefined => {
  const text = pattern
    .replace(/^\^|\$$/g, '')
    .replace(/^\{[^}]*\}/, '*')
    .replace(/^(\(.*?\)|\[[^\]]+\]|\.)[+*]/, '*')
    .replaceAll('\\.', '.');
  return /^(\*\.)?[\w.-]+$/.test(text) ? text : undefined;
};

export function placesOf(rule: string): Place[] {
  const hosts: string[] = [];
  const paths: string[] = [];
  for (const [, not, name, body] of rule.matchAll(CALL)) {
    if (not) continue;
    for (const [, tick, quote] of body!.matchAll(QUOTED)) {
      const value = (tick ?? quote)!;
      if (name!.startsWith('Path')) paths.push(value);
      else {
        const host = name!.endsWith('Regexp') || value.includes('{') ? plainOf(value) : value;
        if (host) hosts.push(host.toLowerCase());
      }
    }
  }
  const path = paths.find((one) => one !== '/');
  return [...new Set(hosts)].map((host) => ({ host, ...(path ? { path } : {}) }));
}
