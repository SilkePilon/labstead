const pattern = /^(?:[a-z0-9_](?:[a-z0-9_-]*[a-z0-9_])?\.)+[a-z0-9-]{2,}$/;

export function readDomain(input: unknown): { domain: string; below: boolean } {
  const text = String(input ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .replace(/[/:?#].*$/, '')
    .replace(/\.$/, '');
  const below = text.startsWith('*.');
  const domain = below ? text.slice(2) : text;
  if (!pattern.test(domain)) throw new Error('Enter a domain such as example.com');
  return { domain, below };
}
