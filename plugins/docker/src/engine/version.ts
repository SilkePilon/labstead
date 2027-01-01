import type { AnyLab, Version } from './types.ts';

let known: { at: number; version: Version } | undefined;

export async function engineVersion(lab: AnyLab): Promise<Version> {
  if (!known || Date.now() - known.at > 600_000)
    known = { at: Date.now(), version: await lab.get<Version>('/version') };
  return known.version;
}

const numbers = (text: string) => text.split('.').map(Number);

export function atLeast({ ApiVersion }: Pick<Version, 'ApiVersion'>, wanted: string): boolean {
  const [major = 0, minor = 0] = numbers(ApiVersion);
  const [wantedMajor = 0, wantedMinor = 0] = numbers(wanted);
  return major > wantedMajor || (major === wantedMajor && minor >= wantedMinor);
}

export const isPodman = ({ Components, Platform }: Version) =>
  /podman/i.test(Platform?.Name ?? '') || (Components ?? []).some(({ Name }) => /podman/i.test(Name));
