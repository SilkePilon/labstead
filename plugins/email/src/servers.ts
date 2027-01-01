export interface Server {
  host: string;
  port: number;
}
interface Known extends Server {
  domains: RegExp;
  help?: string;
}

const appPassword = 'Use an app password, not the password of the account';
const known: Known[] = [
  { domains: /^(gmail|googlemail)\.com$/, host: 'smtp.gmail.com', port: 465, help: appPassword },
  { domains: /^(icloud|me|mac)\.com$/, host: 'smtp.mail.me.com', port: 587, help: appPassword },
  { domains: /^(yahoo|ymail|rocketmail)\./, host: 'smtp.mail.yahoo.com', port: 465, help: appPassword },
  { domains: /^(fastmail\.(com|fm)|sent\.com)$/, host: 'smtp.fastmail.com', port: 465, help: appPassword },
  { domains: /^gmx\.(net|de|at|ch)$/, host: 'mail.gmx.net', port: 465 },
  { domains: /^mailbox\.org$/, host: 'smtp.mailbox.org', port: 465 },
];
const closed = /^(outlook|hotmail|live|msn)\./;

export const domainOf = (address: string) => address.slice(address.lastIndexOf('@') + 1).toLowerCase();

export function serverOf(typed: string | undefined, user: string): Server {
  const text = typed?.trim();
  if (text) {
    const [, host, port] = /^(?:smtps?:\/\/)?(\[[^\]]+\]|[^:/\s]+)(?::(\d+))?\/?$/i.exec(text) ?? [];
    if (!host) throw new Error('The server is a name or IP address, with a port when needed');
    return { host, port: port ? Number(port) : 587 };
  }
  const domain = domainOf(user);
  if (closed.test(domain)) throw new Error('Microsoft no longer lets programs send mail with a password');
  const found = known.find(({ domains }) => domains.test(domain));
  if (!found) throw new Error(`The mail server of ${domain} is not known. Enter it under Server`);
  return { host: found.host, port: found.port };
}
export const helpOf = (host: string) => known.find((server) => server.host === host)?.help;
