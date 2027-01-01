interface Node {
  tag: number;
  start: number;
  end: number;
  from: number;
}

function readNode(bytes: Uint8Array, at: number): Node {
  const tag = bytes[at]!;
  let length = bytes[at + 1]!;
  let start = at + 2;
  if (length & 0x80) {
    const size = length & 0x7f;
    length = 0;
    for (let index = 0; index < size; index++) length = length * 256 + bytes[start + index]!;
    start += size;
  }
  if (start + length > bytes.length) throw new Error('The certificate is cut off');
  return { tag, start, end: start + length, from: at };
}
function children(bytes: Uint8Array, { start, end }: Node): Node[] {
  const list: Node[] = [];
  for (let at = start; at < end; ) {
    const node = readNode(bytes, at);
    list.push(node);
    at = node.end;
  }
  return list;
}

const textOf = (bytes: Uint8Array, { start, end }: Node) => new TextDecoder().decode(bytes.subarray(start, end));
const hex = (bytes: Uint8Array, { start, end }: Node) =>
  Array.from(bytes.subarray(start, end), (one) => one.toString(16).padStart(2, '0')).join('');

function timeOf(bytes: Uint8Array, node: Node): number {
  const text = textOf(bytes, node);
  const full = node.tag === 0x17 ? `${Number(text.slice(0, 2)) < 50 ? '20' : '19'}${text}` : text;
  const [, year, month, day, hour, minute, second] = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)/.exec(full) ?? [];
  return Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute), Number(second));
}

const COMMON_NAME = '550403';
const ORGANIZATION = '55040a';
const ALT_NAMES = '551d11';

function nameOf(bytes: Uint8Array, name: Node): Record<string, string> {
  const parts: Record<string, string> = {};
  for (const set of children(bytes, name))
    for (const pair of children(bytes, set)) {
      const [id, value] = children(bytes, pair);
      if (id && value) parts[hex(bytes, id)] = textOf(bytes, value);
    }
  return parts;
}

export interface CertificateInfo {
  hosts: string[];
  issuer?: string;
  issuedAt: number;
  expiresAt: number;
  der: Uint8Array;
}

export function firstCertificate(pem: string): Uint8Array | undefined {
  const [, body] = /-----BEGIN CERTIFICATE-----([\s\S]*?)-----END CERTIFICATE-----/.exec(pem) ?? [];
  if (!body) return undefined;
  const binary = atob(body.replace(/\s/g, ''));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

export function readCertificate(der: Uint8Array): CertificateInfo {
  const [body] = children(der, readNode(der, 0)) as [Node];
  const fields = children(der, body);
  const skip = fields[0]!.tag === 0xa0 ? 1 : 0;
  const [, , issuer, validity, subject] = fields.slice(skip) as Node[];
  const [from, to] = children(der, validity!) as [Node, Node];
  const extensions = fields.find(({ tag }) => tag === 0xa3);
  const hosts = new Set<string>();
  const common = nameOf(der, subject!)[COMMON_NAME];
  for (const list of extensions ? children(der, extensions) : [])
    for (const extension of children(der, list)) {
      const parts = children(der, extension);
      if (hex(der, parts[0]!) !== ALT_NAMES) continue;
      const content = parts.at(-1)!;
      for (const name of children(der, readNode(der, content.start)))
        if (name.tag === 0x82) hosts.add(textOf(der, name));
    }
  if (hosts.size === 0 && common) hosts.add(common);
  const from_ = nameOf(der, issuer!);
  return {
    hosts: [...hosts],
    issuer: from_[ORGANIZATION] ?? from_[COMMON_NAME],
    issuedAt: timeOf(der, from),
    expiresAt: timeOf(der, to),
    der,
  };
}
