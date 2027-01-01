import type { Draft, machine, platform } from '@labstead/sdk';
import type { AnyLab, Info } from '../engine/types.ts';
import { engineVersion, isPodman } from '../engine/version.ts';
import { type Facts, lastFacts } from '../host/facts.ts';
import { machineId, platformId } from './ids.ts';

let known: { at: number; info: Info } | undefined;
export async function readInfo(lab: AnyLab): Promise<Info> {
  if (!known || Date.now() - known.at > 300_000) known = { at: Date.now(), info: await lab.get<Info>('/info') };
  return known.info;
}

export const isDesktop = ({ OperatingSystem, Name }: Info) =>
  /docker desktop/i.test(OperatingSystem ?? '') || Name === 'docker-desktop';
export const isRootless = ({ SecurityOptions }: Info) =>
  (SecurityOptions ?? []).some((option) => option.includes('rootless'));

export const canRun = (info: Info) => !isDesktop(info) && !isRootless(info);

const archOf = (name = ''): 'amd64' | 'arm64' | 'arm' | 'other' => {
  if (/^(x86_64|amd64)$/.test(name)) return 'amd64';
  if (/^(aarch64|arm64)/.test(name)) return 'arm64';
  return /^arm/.test(name) ? 'arm' : 'other';
};

const systemOf = ({ OperatingSystem = '', OSVersion }: Info) => {
  const [, name, version] = /^(.*?)\s+v?(\d[\w.]*)?(\s|$)/.exec(OperatingSystem) ?? [];
  const os = (name ?? OperatingSystem).replace(/\s*(GNU\/Linux|Linux)$/i, '').trim() || OperatingSystem;
  const number = OSVersion || version;
  return { ...(os ? { os } : {}), ...(number ? { osVersion: number } : {}) };
};

export const hostOf = (lab: AnyLab): string | undefined => {
  const address = (lab.config as Record<string, string>).address?.trim();
  if (!address || /^(unix:|\/)/.test(address)) return undefined;
  const text = address.includes('://') ? address.replace(/^\w+:/, 'http:') : `http://${address}`;
  const host = URL.canParse(text) ? new URL(text).hostname.replace(/^\[|\]$/g, '') : undefined;
  return host && (host.includes('.') || host.includes(':')) && !/^(127\.|::1$|localhost)/.test(host) ? host : undefined;
};

export function findIps(lab: AnyLab, info: Info | undefined, facts: Facts | undefined): string[] {
  const given = hostOf(lab);
  const node = info?.Swarm?.NodeAddr;
  return [...new Set([...(given ? [given] : []), ...(facts?.ips ?? []), ...(node ? [node] : [])])];
}

export async function makeMachine(lab: AnyLab, info: Info, mayRun: boolean): Promise<Draft<typeof machine>> {
  const facts = lastFacts();
  const ips = findIps(lab, info, facts);
  const desktop = isDesktop(info);
  const given = hostOf(lab);
  return {
    id: machineId,
    name: desktop ? 'Docker Desktop' : info.Name || lab.connection.name,
    state: 'online',
    type: desktop ? 'virtual' : (facts?.type ?? 'physical'),
    ...(facts?.shape ? { shape: facts.shape } : {}),
    platform: platformId,
    threads: info.NCPU,
    memorySize: info.MemTotal,
    arch: archOf(info.Architecture),
    ...systemOf(info),
    ...(info.KernelVersion ? { kernel: info.KernelVersion } : {}),
    ...(facts?.model ? { model: facts.model } : {}),
    ...(facts?.chip ? { chip: facts.chip } : {}),
    ...(facts?.machineId ? { machineId: facts.machineId } : {}),
    ...(facts?.uuid && !desktop ? { uuid: facts.uuid } : {}),
    ...(facts?.macs?.length ? { macs: facts.macs } : {}),
    ...(facts?.plugged?.length ? { plugged: facts.plugged } : {}),
    hostnames: [...new Set([info.Name, ...(given && !/^[\d.]+$|:/.test(given) ? [given] : [])])].filter(Boolean),
    ...(ips.length > 0 ? { ips: ips.filter((ip) => /^[\d.]+$|:/.test(ip)) } : {}),
    ...(mayRun && canRun(info) ? {} : { cannot: ['run', 'terminal', ...(mayRun ? [] : ['files'])] }),
  };
}

export async function makePlatform(lab: AnyLab, info: Info | undefined): Promise<Draft<typeof platform>> {
  const version = await engineVersion(lab);
  const name = isPodman(version) ? 'Podman' : info && isDesktop(info) ? 'Docker Desktop' : 'Docker';
  return {
    id: platformId,
    name,
    logo: isPodman(version) ? 'podman' : 'docker',
    state: 'online',
    type: 'containers',
    version: version.Version,
    ...(info ? { machines: [machineId], machine: machineId } : {}),
    shared: false,
  };
}
