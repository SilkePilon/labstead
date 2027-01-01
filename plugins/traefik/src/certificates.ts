import type { certificate, Draft } from '@labstead/sdk';
import { optional, type TraefikLab } from './api.ts';

interface Found {
  sans?: string[] | null;
  commonName?: string;
  notBefore?: string;
  notAfter: string;
  issuerOrg?: string;
  issuerCN?: string;
  certFingerprint: string;
  resolver?: string;
}

export async function collectCertificates(lab: TraefikLab): Promise<Draft<typeof certificate>[]> {
  const found = (await optional<Found[]>(lab, '/api/certificates?per_page=1000')) ?? [];
  return found.flatMap(({ sans, commonName, notBefore, notAfter, issuerOrg, issuerCN, certFingerprint, resolver }) => {
    const hosts = sans?.length ? sans : commonName ? [commonName] : [];
    if (!hosts.length) return [];
    return [
      {
        id: certFingerprint,
        name: commonName || hosts[0]!,
        hosts,
        expiresAt: Date.parse(notAfter),
        issuedAt: notBefore ? Date.parse(notBefore) : undefined,
        issuer: issuerOrg || issuerCN || undefined,
        renews: resolver ? true : undefined,
        fingerprint: certFingerprint,
      },
    ];
  });
}
