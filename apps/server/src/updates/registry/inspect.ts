import type { HubTag } from './hub.ts';
import { type Build, dateOf, type Oci } from './oci.ts';
import { HUB, type ImageRef } from './ref.ts';

export interface ImageInfo {
  digest: string;
  builds: Build[];
  releasedAt: number | null;
  deep: boolean;
  labels: Record<string, string>;
  env: string[];
}
export interface InspectOptions {
  arch?: string;
  deep?: boolean;
  listed?: HubTag;
}

const wantedLabels =
  /^(org\.opencontainers\.image\.(source|url|version|revision|created|documentation|title|ref\.name)|org\.label-schema\.(vcs-url|version|url)|build_version)$/;
const choose = (labels: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(labels).flatMap(([key, value]) =>
      wantedLabels.test(key) ? [[key, String(value).slice(0, 300)]] : [],
    ),
  );

export const versionLabel = (labels: Record<string, string>) => {
  const version = labels['org.opencontainers.image.version'] ?? labels['org.label-schema.version'];
  const base = labels['org.opencontainers.image.ref.name'] === 'ubuntu' && /^\d\d\.\d\d$/.test(version ?? '');
  return version && /\d/.test(version) && !base ? version : undefined;
};
export const sourceLabel = (labels: Record<string, string>) =>
  [
    labels['org.opencontainers.image.source'],
    labels['org.label-schema.vcs-url'],
    labels['org.opencontainers.image.url'],
    labels['org.opencontainers.image.documentation'],
  ].find((link) => /^(https?:\/\/|git@)[^/]*(github\.com|gitlab|codeberg\.org|forgejo|gitea)/.test(link ?? ''));

export const createInspect = (oci: Oci, mayPull: (ref: ImageRef) => boolean) => {
  const buildFor = (builds: Build[], arch?: string) => builds.find((build) => build.arch === arch) ?? builds[0];

  const deeper = async (
    ref: ImageRef,
    info: ImageInfo,
    build: Build | undefined,
    config?: string,
  ): Promise<ImageInfo> => {
    const found = config || !build ? { config, size: build?.size ?? null } : await oci.build(ref, build.digest);
    if (!found.config) return info;
    const { created, labels, env, arch } = await oci.config(ref, found.config);
    const builds = info.builds.map((one) =>
      one === build ? { ...one, arch: one.arch || arch, size: one.size ?? found.size } : one,
    );
    return {
      ...info,
      builds,
      deep: true,
      releasedAt: created ?? info.releasedAt,
      labels: { ...info.labels, ...choose(labels) },
      env,
    };
  };

  const shallow = (found: HubTag): ImageInfo | null =>
    found.digest
      ? { digest: found.digest, builds: found.builds, releasedAt: found.pushed, deep: false, labels: {}, env: [] }
      : null;

  return async (ref: ImageRef, which: string, options: InspectOptions = {}): Promise<ImageInfo> => {
    const { arch, deep = false, listed } = options;
    if (ref.host === HUB) {
      const info = listed && shallow(listed);
      if (info) return deep && mayPull(ref) ? deeper(ref, info, buildFor(info.builds, arch)) : info;
      if (!mayPull(ref)) return { digest: which, builds: [], releasedAt: null, deep: false, labels: {}, env: [] };
    }
    const manifest = await oci.manifest(ref, which);
    const info: ImageInfo = {
      digest: manifest.digest,
      builds: manifest.builds,
      releasedAt: dateOf(manifest.annotations['org.opencontainers.image.created']),
      deep: false,
      labels: choose(manifest.annotations),
      env: [],
    };
    return deep || manifest.config ? deeper(ref, info, buildFor(info.builds, arch), manifest.config) : info;
  };
};
export type Inspect = ReturnType<typeof createInspect>;
