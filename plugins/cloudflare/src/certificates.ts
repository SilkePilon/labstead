import type { certificate, Draft } from '@labstead/sdk';
import { type CloudLab, listOf, readZones, unlessRefused } from './api.ts';

interface Pack {
  id: string;
  type: string;
  status: string;
  certificate_authority?: string;
  primary_certificate?: string;
  hosts?: string[];
  certificates?: { id: string; hosts?: string[]; issuer?: string; expires_on?: string; uploaded_on?: string }[];
  validation_errors?: { message?: string }[];
}

const automatic = new Set(['universal', 'advanced', 'total_tls']);
const authorities: Record<string, string> = {
  google: 'Google Trust Services',
  lets_encrypt: "Let's Encrypt",
  ssl_com: 'SSL.com',
  digicert: 'DigiCert',
};

export async function collectCertificates(lab: CloudLab): Promise<Draft<typeof certificate>[]> {
  const found: Draft<typeof certificate>[] = [];
  for (const { id: zone, name } of await readZones(lab)) {
    const path = `/zones/${zone}/ssl/certificate_packs`;
    const packs = (await unlessRefused(listOf<Pack>(lab, path, { per_page: 50 }))) ?? [];
    for (const pack of packs) {
      const main = pack.certificates?.find(({ id }) => id === pack.primary_certificate) ?? pack.certificates?.[0];
      if (pack.status !== 'active' || !main?.expires_on) continue;
      found.push({
        id: pack.id,
        name,
        hosts: main.hosts ?? pack.hosts ?? [name],
        expiresAt: Date.parse(main.expires_on),
        issuedAt: main.uploaded_on ? Date.parse(main.uploaded_on) : undefined,
        issuer: authorities[pack.certificate_authority ?? ''] ?? main.issuer,
        renews: automatic.has(pack.type),
        problem: pack.validation_errors?.find(({ message }) => message)?.message,
        link: `https://dash.cloudflare.com/?to=/:account/${name}/ssl-tls/edge-certificates`,
      });
    }
  }
  return found;
}
