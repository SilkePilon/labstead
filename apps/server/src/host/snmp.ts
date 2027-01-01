import type { Value } from '@labstead/sandbox';
import { HostError } from '@labstead/sdk/runtime';
import type { Session, Varbind } from 'net-snmp';
import { stopReason } from './faults.ts';
import { readAddress, showPlace } from './net/addresses.ts';
import { resolvePlace } from './net/dial.ts';
import type { Work } from './work.ts';

type Snmp = typeof import('net-snmp');
type Plain = string | number | null;

const MOST_ROWS = 50_000;
const ROWS_AT_ONCE = 20;
const PER_REQUEST = 20;
const nothing = new Set([128, 129, 130, 5]);
const FLOAT_TAG = Buffer.from([0x9f, 0x78, 0x04]);

const readCounter = (data: Buffer) => Number(data.length === 0 ? 0n : BigInt(`0x${data.toString('hex')}`));

function readText(data: Buffer): string {
  const text = data.toString();
  const clean = text.endsWith('\0') ? text.replace(/\0+$/, '') : text;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters mark binary values
  return /[\0-\x08\x0e-\x1f\x7f\ufffd]/.test(clean)
    ? [...data].map((byte) => byte.toString(16).padStart(2, '0')).join(':')
    : clean;
}

function plain({ type, value }: Varbind): Plain {
  const kind = type as number;
  if (nothing.has(kind) || value === null || value === undefined) return null;
  if (!Buffer.isBuffer(value)) return typeof value === 'number' ? value : `${value}`;
  if (kind === 70) return readCounter(value);
  if (kind === 68 && value.subarray(0, 3).equals(FLOAT_TAG)) return value.readFloatBE(3);
  return readText(value);
}

const pickProtocol = (protocols: object, wanted: string | undefined, usual: string) => {
  const name = (wanted || usual).toLowerCase().replaceAll('-', '');
  const found = (protocols as Record<string, unknown>)[name];
  if (typeof found !== 'number') throw new HostError('input', `${wanted} is not a protocol that SNMP knows`);
  return found;
};

function openSession(
  snmp: Snmp,
  target: string,
  port: number,
  family: number,
  fields: Record<string, string>,
): Session {
  const options = {
    port,
    retries: 1,
    timeout: 3000,
    transport: family === 6 ? 'udp6' : 'udp4',
    idBitsSize: 32,
  } as const;
  const version = fields.version || (fields.user ? '3' : '2c');
  if (!version.startsWith('3')) {
    const number = version === '1' ? snmp.Version1 : snmp.Version2c;
    return snmp.createSession(target, fields.community || 'public', { ...options, version: number } as never);
  }
  const { user = '', authPassword, privacyPassword } = fields;
  const level = privacyPassword ? 'authPriv' : authPassword ? 'authNoPriv' : 'noAuthNoPriv';
  return snmp.createV3Session(
    target,
    {
      name: user,
      level: snmp.SecurityLevel[level],
      ...(authPassword
        ? { authProtocol: pickProtocol(snmp.AuthProtocols, fields.authProtocol, 'sha'), authKey: authPassword }
        : {}),
      ...(privacyPassword
        ? { privProtocol: pickProtocol(snmp.PrivProtocols, fields.privacyProtocol, 'aes'), privKey: privacyPassword }
        : {}),
    } as never,
    options as never,
  );
}

function explain(error: unknown, where: string): HostError {
  if (error instanceof HostError) return error;
  const { name = '', message = '' } = error as Error;
  if (name === 'RequestTimedOutError')
    return new HostError('timeout', `${where}: no answer in time. The community name may be wrong`);
  if (/digest|user ?name|security|decrypt|authentication|engine/i.test(message))
    return new HostError('login', `${where}: the user or a password is wrong`);
  return new HostError('answer', `${where}: ${message}`);
}

async function use<T>(work: Work, run: (session: Session, snmp: Snmp) => Promise<T>): Promise<T> {
  const snmp = (await import('net-snmp')).default as unknown as Snmp;
  const { address, fields } = work.context.link;
  const read = readAddress(address ?? '', 'udp');
  if (!read?.host) throw new HostError('input', 'The address is not complete');
  const place = { host: read.host, port: read.port ?? 161, anywhere: true };
  const where = showPlace(place.host, place.port);
  const leave = await work.allowance.requests.enter(work.signal);
  let session: Session | undefined;
  let stop: (() => void) | undefined;
  try {
    const target = await resolvePlace(place);
    session = openSession(snmp, target.address, place.port, target.family, fields);
    const failed = new Promise<never>((_, reject) => {
      stop = () => reject(stopReason(work.signal));
      session!.on('error', reject);
      work.signal.addEventListener('abort', stop, { once: true });
    });
    return await Promise.race([run(session, snmp), failed]);
  } catch (error) {
    throw explain(error, where);
  } finally {
    if (stop) work.signal.removeEventListener('abort', stop);
    session?.close();
    leave();
  }
}

const getSome = (session: Session, oids: string[]) =>
  new Promise<Varbind[]>((resolve, reject) => {
    session.get(oids, (error, found) => (error ? reject(error) : resolve(found ?? [])));
  });

const isMissing = (error: unknown) => (error as { status?: number }).status === 2;
const bareOid = (oid: string) => oid.replace(/^\./, '');

export const snmpGet = (work: Work, wanted: string[]): Promise<Value> =>
  use(work, async (session) => {
    const answer: Record<string, Plain> = Object.fromEntries(wanted.map((oid) => [oid, null]));
    const names = new Map(wanted.map((oid) => [bareOid(oid), oid]));
    const oids = [...names.keys()];
    const keep = (list: Varbind[]) => {
      for (const found of list) answer[names.get(found.oid) ?? found.oid] = plain(found);
    };
    for (let at = 0; at < oids.length; at += PER_REQUEST) {
      const part = oids.slice(at, at + PER_REQUEST);
      try {
        keep(await getSome(session, part));
      } catch (error) {
        if (!isMissing(error)) throw error;
        for (const oid of part) {
          try {
            keep(await getSome(session, [oid]));
          } catch (problem) {
            if (!isMissing(problem)) throw problem;
          }
        }
      }
    }
    return answer;
  });

export const snmpWalk = (work: Work, oid: string): Promise<Value> =>
  use(work, async (session) => {
    const answer: Record<string, Plain> = {};
    let rows = 0;
    await new Promise<void>((resolve, reject) => {
      const feed = (list: Varbind[]) => {
        for (const found of list) {
          if (++rows > MOST_ROWS) return true;
          answer[found.oid] = plain(found);
        }
        return work.signal.aborted;
      };
      session.subtree(bareOid(oid), ROWS_AT_ONCE, feed as never, (error) =>
        error && !isMissing(error) ? reject(error) : resolve(),
      );
    });
    if (rows > MOST_ROWS) throw new HostError('large', `${oid} has more than ${MOST_ROWS} values`);
    return answer;
  });
