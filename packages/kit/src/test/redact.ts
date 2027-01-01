import { createHash } from 'node:crypto';

const secretName =
  /(api_?key|token|password|passwd|passphrase|secret|credential|cookie|authorization|private_?key|license)/i;
const serialName = /(serial(_?(number|no|num))?|machine_?id|system_?id|uuid|udid|host_?id|fingerprint|wwn)$/i;
const personName =
  /^(user_?name|display_?name|full_?name|first_?name|last_?name|owner|author|login|nick_?name|friendly_?name)$/i;
const hostName = /^(host_?name|node_?name|computer_?name|server_?name|ssid|fqdn|domain_?name)$/i;
const placeName = /^(latitude|longitude|lat|lon|lng|city|street|postcode|zip)$/i;
const people = ['Alex', 'Sam', 'Robin', 'Kim', 'Charlie', 'Jamie', 'Morgan', 'Riley'];

const ipv4 =
  /\b(?!0\.0\.0\.0\b|127\.|255\.255\.|192\.0\.2\.|198\.51\.100\.|203\.0\.113\.)(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g;
const ipv6 =
  /(?<![\w:])(?!2001:db8:)(?:f[cde][0-9a-f]{2}|2[0-9a-f]{3}):(?:[0-9a-f]{0,4}:){1,6}[0-9a-f]{0,4}(?![\w:])/gi;
const mac = /\b(?!00:00:00:00:00:00|02:00:00:00:)(?:[0-9a-f]{2}:){5}[0-9a-f]{2}\b/gi;
const email = /[\w.+-]+@(?!example\.(?:com|org|net)\b|[\w.-]+\.example\b)[\w-]+(?:\.[\w-]+)+/g;
const jwt = /\beyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]*/g;

export interface RedactorOptions {
  secrets?: string[];
  hosts?: string[];
  names?: string[];
}

const plainHosts = new Set(['localhost', 'localdomain', 'none', 'unknown', 'example', 'service.example']);
const isName = (text: string) =>
  text.length > 2 && !plainHosts.has(text.toLowerCase()) && !/^[0-9a-f]{12,64}$/.test(text) && !/^[\d.:]+$/.test(text);

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export class Redactor {
  readonly #known = new Map<string, string>();
  readonly #counts = new Map<string, number>();
  readonly #hosts = new Set<string>();
  readonly #fixed: [RegExp, string][];

  constructor({ secrets = [], hosts = [], names = [] }: RedactorOptions = {}) {
    const list = (texts: string[], make: (index: number) => string) =>
      texts
        .filter((text) => text.length > 2)
        .map((text, index): [RegExp, string] => [new RegExp(literal(text), 'gi'), make(index)]);
    this.#fixed = [
      ...list(secrets, () => 'secret'),
      ...list(
        secrets.map((text) => encodeURIComponent(text)),
        () => 'secret',
      ),
      ...list(
        secrets.map((text) => Buffer.from(text).toString('base64')),
        () => 'secret',
      ),
      ...list(hosts, (index) => (index === 0 ? 'service.example' : `service-${index + 1}.example`)),
      ...list(names, (index) => people[index % people.length]!.toLowerCase()),
    ];
  }

  learn(value: unknown, key = ''): void {
    if (Array.isArray(value)) for (const entry of value) this.learn(entry, key);
    else if (value !== null && typeof value === 'object')
      for (const [name, entry] of Object.entries(value)) this.learn(entry, name);
    else if (typeof value === 'string' && hostName.test(key) && !this.#hosts.has(value) && isName(value)) {
      this.#hosts.add(value);
      this.#fixed.push([new RegExp(`(?<![\\w-])${literal(value)}(?![\\w-])`, 'gi'), `host-${this.#hosts.size}`]);
    }
  }

  text(text: string): string {
    let clean = text;
    for (const [pattern, replacement] of this.#fixed) clean = clean.replace(pattern, replacement);
    return clean
      .replace(jwt, 'secret')
      .replace(email, (found) =>
        this.#same('email', found, (n) => `${people[n % people.length]!.toLowerCase()}@example.com`),
      )
      .replace(mac, (found) =>
        this.#same('mac', found.toLowerCase(), (n) => `02:00:00:00:${hex(n >> 8)}:${hex(n & 255)}`),
      )
      .replace(ipv6, (found) => this.#same('ipv6', found.toLowerCase(), (n) => `2001:db8::${(n + 1).toString(16)}`))
      .replace(ipv4, (found) =>
        this.#same(
          'ipv4',
          found,
          (n) => `${['192.0.2', '198.51.100', '203.0.113'][Math.floor(n / 250) % 3]}.${(n % 250) + 1}`,
        ),
      );
  }

  value(value: unknown, key = ''): unknown {
    if (typeof value === 'string') return this.#string(value, key);
    if (typeof value === 'number') return placeName.test(key) ? 0 : value;
    if (Array.isArray(value)) return value.map((entry) => this.value(entry, key));
    if (value === null || typeof value !== 'object' || value instanceof Uint8Array) return value;
    return Object.fromEntries(
      Object.entries(value).map(([name, entry]) => [
        this.text(name),
        this.#pair(value as Record<string, unknown>, name, entry),
      ]),
    );
  }

  #pair(holder: Record<string, unknown>, name: string, entry: unknown): unknown {
    const label = holder.name ?? holder.Name ?? holder.key;
    const isValue = /^value$/i.test(name) && typeof label === 'string' && secretName.test(label);
    return this.value(entry, isValue ? label : name);
  }

  #string(text: string, key: string): string {
    if (text === '') return text;
    if (secretName.test(key)) return 'secret';
    if (serialName.test(key)) return this.#same('serial', text, () => shaped(text));
    if (personName.test(key)) return this.#same('person', text, (n) => people[n % people.length]!);
    if (placeName.test(key)) return 'Somewhere';
    const setting = /^([A-Za-z_][\w.-]*)=(.+)$/s.exec(text);
    if (setting && secretName.test(setting[1]!)) return `${setting[1]}=secret`;
    return this.text(text);
  }

  #same(sort: string, found: string, make: (count: number) => string): string {
    const key = `${sort} ${found}`;
    const known = this.#known.get(key);
    if (known !== undefined) return known;
    const count = this.#counts.get(sort) ?? 0;
    this.#counts.set(sort, count + 1);
    const made = make(count);
    this.#known.set(key, made);
    return made;
  }
}

const hex = (value: number) => value.toString(16).padStart(2, '0');

function shaped(text: string): string {
  const digits = createHash('sha256').update(`${process.pid} ${text}`).digest();
  return [...text]
    .map((letter, index) => {
      const dice = digits[index % digits.length]! + index;
      if (/[0-9]/.test(letter)) return String(dice % 10);
      if (/[a-f]/.test(letter)) return 'abcdef'[dice % 6];
      if (/[g-z]/.test(letter)) return 'ghijklmnopqrstuvwxyz'[dice % 20];
      if (/[A-Z]/.test(letter)) return 'ABCDEF'[dice % 6];
      return letter;
    })
    .join('');
}
