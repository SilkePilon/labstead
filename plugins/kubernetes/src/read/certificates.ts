import type { certificate, Draft, issue } from '@labstead/sdk';
import { type AnyLab, find } from '../api/client.ts';
import { resources } from '../api/resources.ts';
import { fingerprint } from '../digest.ts';
import type { Snapshot } from '../live/cluster.ts';
import { firstCertificate, readCertificate } from './x509.ts';

export type CertificateDraft = Draft<typeof certificate>;

const PATIENCE = 10 * 60_000;

export const managedCertificates = (snapshot: Snapshot, prints: ReadonlyMap<string, string>): CertificateDraft[] =>
  snapshot.certificates
    .filter(({ expires }) => expires !== undefined)
    .map((one) => ({
      id: `${one.space}/${one.name}`,
      name: one.hosts[0] ?? one.name,
      hosts: one.hosts,
      expiresAt: one.expires!,
      issuedAt: one.issued,
      issuer: one.issuer,
      renews: true,
      problem: one.failure ?? (one.ready ? undefined : one.message),
      fingerprint: prints.get(`${one.space}/${one.secret}`),
    }));

export const readFailures = ({ certificates }: Snapshot, now: number): Draft<typeof issue>[] =>
  certificates.flatMap(({ space, name, hosts, issuer, expires, ready, changed, failed, failure }) => {
    const since = failed ?? (ready ? undefined : changed);
    if (since === undefined || (failed === undefined && now - since < PATIENCE)) return [];
    return [
      {
        id: `certificate/${space}/${name}`,
        name: `Certificate ${hosts[0] ?? name} was not ${expires ? 'renewed' : 'issued'}`,
        level: ready ? ('look' as const) : ('bad' as const),
        why: failure ?? `The issuer ${issuer} did not issue it`,
        since,
      },
    ];
  });

const AGAIN = 6 * 3_600_000;

export class SecretCertificates {
  #known = new Map<string, { at: number; draft?: CertificateDraft }>();
  #managed = new Map<string, { issued?: number; print?: string }>();
  denied = false;

  async read(lab: AnyLab, snapshot: Snapshot, now: number): Promise<CertificateDraft[]> {
    const managed = new Set(snapshot.certificates.map(({ space, secret }) => `${space}/${secret}`));
    const wanted = new Set(
      [
        ...[...snapshot.ingresses, ...snapshot.ingressRoutes].flatMap(({ space, secrets }) =>
          secrets.map((name) => `${space}/${name}`),
        ),
        ...snapshot.gateways.flatMap(({ space, listeners }) =>
          listeners.flatMap(({ secrets }) => secrets.map((name) => `${space}/${name}`)),
        ),
      ].filter((id) => !managed.has(id)),
    );
    for (const id of this.#known.keys()) if (!wanted.has(id)) this.#known.delete(id);
    for (const id of wanted) {
      const known = this.#known.get(id);
      if (this.denied || (known && now - known.at < AGAIN)) continue;
      this.#known.set(id, { at: now, draft: await this.#one(lab, id) });
    }
    await this.#readPrints(lab, snapshot);
    return [...this.#known.values()].map(({ draft }) => draft).filter((draft) => draft !== undefined);
  }

  get prints(): Map<string, string> {
    return new Map([...this.#managed].flatMap(([id, { print }]) => (print ? [[id, print] as const] : [])));
  }

  async #readPrints(lab: AnyLab, { certificates }: Snapshot): Promise<void> {
    const issued = new Map(
      certificates.flatMap((one) => (one.issued ? [[`${one.space}/${one.secret}`, one.issued]] : [])),
    );
    for (const id of this.#managed.keys()) if (!issued.has(id)) this.#managed.delete(id);
    for (const [id, time] of issued) {
      if (this.denied || this.#managed.get(id)?.issued === time) continue;
      this.#managed.set(id, { issued: time, print: (await this.#one(lab, id))?.fingerprint });
    }
  }

  async #one(lab: AnyLab, id: string): Promise<CertificateDraft | undefined> {
    const [space, name = ''] = id.split('/');
    try {
      const secret = await find(lab, resources.secrets, space, name);
      const der = firstCertificate(atob(secret?.data?.['tls.crt'] ?? ''));
      if (!der) return undefined;
      const { hosts, issuer, issuedAt, expiresAt } = readCertificate(der);
      return {
        id,
        name: hosts[0] ?? name,
        hosts,
        issuer,
        issuedAt,
        expiresAt,
        renews: false,
        fingerprint: fingerprint(der),
      };
    } catch (error) {
      if ((error as { code?: string }).code === 'denied') this.denied = true;
      return undefined;
    }
  }
}
