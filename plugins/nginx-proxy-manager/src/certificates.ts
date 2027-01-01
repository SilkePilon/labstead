import type { certificate, Draft } from '@labstead/sdk';
import { linkOf, listOf, type ProxyLab } from './api.ts';

interface Row {
  id: number | string;
  provider: string;
  nice_name?: string;
  domain_names: string[];
  expires_on: string;
  created_on?: string;
}

const LETS_ENCRYPT = 'letsencrypt';
const timeOf = (text: string | undefined) => {
  const at = Date.parse(text ? `${text.replace(' ', 'T').replace(/Z$/, '')}Z` : '');
  return Number.isNaN(at) ? undefined : at;
};

export async function collectCertificates(lab: ProxyLab): Promise<Draft<typeof certificate>[]> {
  const rows = await listOf<Row>(lab, 'certificates');
  return rows.flatMap(({ id, provider, nice_name: name, domain_names: hosts, expires_on }) => {
    const expiresAt = timeOf(expires_on);
    if (!expiresAt || !hosts.length) return [];
    const renews = provider === LETS_ENCRYPT;
    return [
      {
        id: String(id),
        name: name || hosts[0]!,
        hosts,
        expiresAt,
        renews,
        issuer: renews ? "Let's Encrypt" : undefined,
        link: linkOf(lab, 'certificates'),
        cannot: renews ? [] : ['renew'],
      },
    ];
  });
}

export async function renew(lab: ProxyLab, { id }: { id: string }): Promise<void> {
  lab.step('Waiting for the certificate');
  await lab.post(`/api/nginx/certificates/${encodeURIComponent(id)}/renew`, undefined, { timeout: '10m' });
  lab.refresh('certificates');
}
