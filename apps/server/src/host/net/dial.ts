import { type LookupAddress, lookup } from 'node:dns';
import { connect, isIP, type Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import { connect as connectTls, type PeerCertificate, type TLSSocket } from 'node:tls';
import { HostError } from '@labstead/sdk/runtime';
import { asFault, stopReason } from '../faults.ts';
import type { Trust } from '../types.ts';
import { isLocalAddress, showPlace } from './addresses.ts';
import { inCluster, onlyInside, readService } from './inside.ts';
import type { Place } from './places.ts';

const CONNECT_MS = 10_000;

export interface Tls {
  ca?: string | Buffer;
  cert?: string | Buffer;
  key?: string | Buffer;
  servername?: string;
  anyCertificate?: boolean;
}
export interface Secured extends Tls {
  trust: Trust;
  link: string;
}

export type Dial = (place: Place, signal: AbortSignal) => Promise<Duplex>;

type Found = (error: Error | null, addresses: LookupAddress[]) => void;
const findName = (place: Place) => (name: string, options: object, found: Found) => {
  lookup(name, { ...options, all: true }, (error, addresses) => {
    if (error) return found(readService(name)?.sure && !inCluster() ? onlyInside('cluster') : error, []);
    const allowed = place.anywhere ? addresses : addresses.filter(({ address }) => !isLocalAddress(address));
    if (allowed.length > 0) return found(null, allowed);
    found(
      new HostError('blocked', `${name} leads to ${addresses[0]?.address}, an address inside the home network`),
      [],
    );
  });
};

function settle<S extends Duplex>(
  socket: S,
  ready: string,
  where: string,
  signal: AbortSignal,
  check: () => void,
): Promise<S> {
  return new Promise((resolve, reject) => {
    const finish = (error?: unknown) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', stop);
      socket.off('error', fail).off('close', closed).off(ready, done);
      socket.on('error', () => {});
      if (error === undefined) return resolve(socket);
      socket.destroy();
      reject(asFault(error, where));
    };
    const fail = (error: Error) => finish(error);
    const closed = () => finish(new HostError('connect', `${where}: the connection was closed`));
    const stop = () => finish(stopReason(signal));
    const done = () => {
      try {
        check();
        finish();
      } catch (error) {
        finish(error);
      }
    };
    const timer = setTimeout(() => finish(new HostError('timeout', `${where}: no answer in time`)), CONNECT_MS);
    socket.on('error', fail).on('close', closed).on(ready, done);
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) stop();
  });
}

export const resolvePlace = (place: Place): Promise<LookupAddress> =>
  new Promise((resolve, reject) => {
    findName(place)(place.host, {}, (error, [first]) => {
      if (error || !first) reject(asFault(error ?? new HostError('name'), place.host));
      else resolve(first);
    });
  });

export function dial(place: Place, signal: AbortSignal): Promise<Socket> {
  const socket = connect({
    host: place.host,
    port: place.port,
    allowHalfOpen: true,
    autoSelectFamily: true,
    noDelay: true,
    keepAlive: true,
    lookup: findName(place) as never,
  });
  return settle(socket, 'connect', showPlace(place.host, place.port), signal, () => {});
}

export function dialSocket(path: string, signal: AbortSignal): Promise<Socket> {
  return settle(connect({ path, allowHalfOpen: true }), 'connect', path, signal, () => {});
}

const nameOf = (names: PeerCertificate['subject'] | undefined): string | undefined => {
  const name = names?.CN ?? names?.O;
  return Array.isArray(name) ? name[0] : name;
};

export function judge(socket: TLSSocket, place: Place, secured: Secured): void {
  if (secured.anyCertificate || socket.authorized) return;
  const where = showPlace(place.host, place.port);
  const certificate = socket.getPeerCertificate();
  const fingerprint = certificate?.fingerprint256;
  const reason = `${socket.authorizationError}`;
  const local = place.anywhere && (socket.remoteAddress === undefined || isLocalAddress(socket.remoteAddress));
  if (!fingerprint || secured.ca || !local) {
    throw new HostError('certificate', `${where}: the certificate is not trusted (${reason})`, {
      place: where,
      reason,
    });
  }
  const known = secured.trust.known(secured.link, where);
  if (known === undefined) {
    const subject = nameOf(certificate.subject);
    const issuer = nameOf(certificate.issuer);
    secured.trust.remember(secured.link, where, {
      kind: 'certificate',
      fingerprint,
      ...(subject ? { subject } : {}),
      ...(issuer ? { issuer } : {}),
      until: certificate.valid_to,
    });
  } else if (known !== fingerprint) {
    throw new HostError('changed', `${where} shows another certificate than before`, {
      place: where,
      before: known,
      now: fingerprint,
    });
  }
}

export function openTls(raw: Duplex, place: Place, secured: Secured, signal: AbortSignal): Promise<TLSSocket> {
  const { ca, cert, key } = secured;
  const name = secured.servername ?? place.host;
  const socket = connectTls({
    socket: raw,
    ...(isIP(name) ? { host: name } : { servername: name }),
    ...(ca ? { ca } : {}),
    ...(cert ? { cert } : {}),
    ...(key ? { key } : {}),
    rejectUnauthorized: false,
  });
  return settle(socket, 'secureConnect', showPlace(place.host, place.port), signal, () =>
    judge(socket, place, secured),
  );
}
