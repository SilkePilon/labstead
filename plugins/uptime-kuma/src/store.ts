import { hostOf } from '../../_checks/values.ts';
import { type KumaLab, linkOf } from './options.ts';
import {
  type Beat,
  type Certificate,
  type Check,
  type Found,
  pausedState,
  resultOf,
  sinceOf,
  type Target,
  targetOf,
  timeOf,
  typeOf,
} from './shape.ts';

interface Monitor extends Target {
  id: number;
  name: string;
  active: boolean | number;
  ignoreTls?: boolean;
}
interface Certified {
  valid?: boolean;
  certInfo?: {
    subject?: { CN?: string };
    issuer?: { O?: string; CN?: string };
    subjectaltname?: string;
    valid_from?: string;
    valid_to?: string;
    fingerprint256?: string;
  } | null;
}
type Live = Beat & { monitorID: number };

const KEPT = 100;
const momentOf = (text: string | undefined) => {
  const at = Date.parse(text ?? '');
  return Number.isNaN(at) ? undefined : at;
};
const namesOf = (text: string | undefined) =>
  (text ?? '').split(', ').flatMap((part) => (part.startsWith('DNS:') ? [part.slice('DNS:'.length)] : []));

export class Store {
  readonly #monitors = new Map<string, Monitor>();
  readonly #beats = new Map<string, Beat[]>();
  readonly #certificates = new Map<string, Certified>();
  #isListed = false;
  version: string | undefined;

  take(name: string, parts: unknown[]): boolean {
    const [first, second] = parts;
    const id = String(first);
    if (name === 'info') this.version = (first as { version?: string }).version ?? this.version;
    else if (name === 'monitorList') {
      this.#monitors.clear();
      this.#add(first as Record<string, Monitor>);
      this.#isListed = true;
    } else if (name === 'updateMonitorIntoList') this.#add(first as Record<string, Monitor>);
    else if (name === 'deleteMonitorFromList') this.#monitors.delete(id);
    else if (name === 'heartbeatList') this.#beats.set(id, second as Beat[]);
    else if (name === 'heartbeat') {
      const { monitorID, ...beat } = first as Live;
      this.#beats.set(String(monitorID), [...(this.#beats.get(String(monitorID)) ?? []), beat].slice(-KEPT));
    } else if (name === 'certInfo') this.#certificates.set(id, JSON.parse(String(second)) as Certified);
    else return false;
    return true;
  }

  get isComplete(): boolean {
    return this.#isListed && [...this.#monitors.keys()].every((id) => this.#beats.has(id));
  }

  #add(monitors: Record<string, Monitor>): void {
    for (const [id, monitor] of Object.entries(monitors)) this.#monitors.set(id, monitor);
  }

  found(lab: KumaLab): Found {
    const monitors = [...this.#monitors].filter(([, { type }]) => type !== 'group');
    const certificates = new Map<string, Certificate>();
    const check = monitors.flatMap(([id, monitor]): Check[] => {
      const beats = this.#beats.get(id) ?? [];
      const last = beats.at(-1);
      const link = linkOf(lab, `dashboard/${id}`);
      const target = targetOf(monitor);
      const about = { id, name: monitor.name, link, type: typeOf(monitor.type), target };
      if (!monitor.active) return [{ ...about, ...pausedState, checkedAt: timeOf(last?.time), cannot: ['pause'] }];
      const certified = this.#certificates.get(id);
      const made = certified && certificateOf(certified, hostOf(target), Boolean(monitor.ignoreTls));
      if (made) certificates.set(made.id, { ...made, link });
      return last ? [{ ...about, since: sinceOf(beats), ...resultOf(last), cannot: ['resume'] }] : [];
    });
    return { check, certificate: [...certificates.values()] };
  }
}

function certificateOf({ valid, certInfo }: Certified, host: string | undefined, isIgnored: boolean) {
  const expiresAt = momentOf(certInfo?.valid_to);
  const names = namesOf(certInfo?.subjectaltname);
  const name = certInfo?.subject?.CN ?? names[0] ?? host;
  if (!certInfo || !expiresAt || !name) return undefined;
  const fingerprint = certInfo.fingerprint256?.replaceAll(':', '').toLowerCase();
  const isUntrusted = valid === false && !isIgnored && expiresAt > Date.now();
  return {
    id: fingerprint ?? name,
    name,
    hosts: names.length ? names : [name],
    expiresAt,
    issuedAt: momentOf(certInfo.valid_from),
    issuer: certInfo.issuer?.O ?? certInfo.issuer?.CN,
    fingerprint,
    problem: isUntrusted ? 'Not trusted' : undefined,
  } satisfies Certificate;
}
