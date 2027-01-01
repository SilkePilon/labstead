import type { UpdatePolicy } from '@labstead/protocol';
import type { Charts } from './charts/client.ts';
import { parseChart } from './charts/ref.ts';
import { DAY, HOUR } from './clock.ts';
import { engineOf } from './engines.ts';
import { type KnownRule, knownRepo, knownRule, successorOf } from './known.ts';
import type { Notes, NotesAnswer } from './notes/index.ts';
import { Refused } from './registry/gate.ts';
import type { Hub, HubTag } from './registry/hub.ts';
import { type ImageInfo, type Inspect, sourceLabel, versionLabel } from './registry/inspect.ts';
import { type Cursor, missing, type Oci, pushOrdered } from './registry/oci.ts';
import { HUB, type ImageRef, sourceOf, writeRef } from './registry/ref.ts';
import type { Store } from './store.ts';
import type { Found, Lane, Offer, OfferImage, RunningImage, Wanted } from './types.ts';
import { type Candidate, pick } from './versions/pick.ts';
import { showDigest, showStep, showVersion } from './versions/show.ts';
import { compareNumbers, parseTag } from './versions/tag.ts';

export interface TrackTools {
  oci: Oci;
  hub: Hub;
  inspect: Inspect;
  charts: Charts;
  findChart(name: string, version: string): Promise<string | undefined>;
  notes: Notes;
  store: Store;
  now(): number;
}

const triesPerLane = 4;
const unwanted =
  /^(sha256-|sha-?|commit-|pr-?\d|renovate|dependabot|buildcache|cache)|\.(sig|att|sbom)$|^[0-9a-f]{40}$/i;
const numbersOf = (tag: string) => {
  const parsed = parseTag(tag);
  return parsed.kind === 'version' ? parsed.numbers : undefined;
};

export const createTracker = ({ oci, hub, inspect, charts, findChart, notes, store, now }: TrackTools) => {
  const { cache } = store;

  const newestOnHub = async (ref: ImageRef): Promise<HubTag[]> => {
    const key = `hub ${ref.path}`;
    const old = cache.get<HubTag[]>(key, HOUR);
    if (old) return old;
    const list = await hub.newest(ref);
    cache.set(key, list);
    return list;
  };

  const tagsOf = async (ref: ImageRef, installed: string): Promise<string[]> => {
    const useful = (tags: readonly string[]) => tags.filter((tag) => !unwanted.test(tag));
    if (ref.host === HUB) {
      const key = `tags ${ref.path}`;
      const known = cache.get<string[]>(key, 30 * DAY);
      if (!known) cache.set(key, useful((await oci.tags(ref)).tags));
      const page = (await newestOnHub(ref)).map(({ name }) => name);
      return [...new Set([...(known ?? cache.get<string[]>(key)!), ...useful(page)])];
    }
    if (!pushOrdered(ref.host)) return (await oci.tags(ref)).tags;
    const key = `tags ${ref.host}/${ref.path} ${installed}`;
    const old = cache.get<{ tags: string[]; cursor?: Cursor }>(key);
    const { tags, cursor, whole } = old?.cursor ? await oci.tags(ref, old.cursor) : await oci.tagsAfter(ref, installed);
    const since = whole ? tags.slice(tags.indexOf(installed) + 1) : [...(old?.tags ?? []), ...tags];
    const all = [...new Set(useful(since))];
    const next = cursor ?? old?.cursor;
    cache.set(key, { tags: all, ...(next && { cursor: next }) });
    return all;
  };

  const digestOf = async (ref: ImageRef, tag: string): Promise<string | null> =>
    ref.host === HUB ? ((await onHub(ref, tag))?.digest ?? null) : oci.digest(ref, tag);

  const look = async (ref: ImageRef, which: string, arch?: string, deep = false): Promise<ImageInfo> => {
    const listed = ref.host === HUB ? await onHub(ref, which) : undefined;
    const digest = which.startsWith('sha256:') ? which : (listed?.digest ?? (await oci.digest(ref, which)));
    if (!digest) throw new Refused(404, `https://${ref.host}/v2/${ref.path}`);
    const key = `image ${ref.host}/${ref.path} ${digest}`;
    const old = cache.get<ImageInfo>(key);
    if (old && (old.deep || !deep)) return old;
    const info = await inspect(ref, digest, { ...(arch && { arch }), deep, ...(listed && { listed }) });
    cache.set(key, info);
    return info;
  };
  const onHub = async (ref: ImageRef, which: string): Promise<HubTag | undefined> => {
    const listed = (await newestOnHub(ref)).find(({ name, digest }) => digest && (name === which || digest === which));
    if (listed || which.startsWith('sha256:')) return listed;
    const key = `hub ${ref.path} ${which}`;
    const old = cache.get<HubTag>(key, 7 * DAY);
    if (old) return old;
    const found = await hub.tag(ref, which);
    if (found) cache.set(key, found);
    return found ?? undefined;
  };

  const nameFor = async (ref: ImageRef, digest: string, arch?: string): Promise<string | undefined> => {
    const key = `name ${ref.host}/${ref.path} ${digest}`;
    const old = cache.get<string>(key);
    if (old) return old;
    const twins = (ref.host === HUB ? await newestOnHub(ref) : [])
      .filter((tag) => tag.digest === digest || tag.builds.some((build) => build.digest === digest))
      .map(({ name }) => parseTag(name))
      .filter((tag) => tag.kind === 'version')
      .sort((a, b) => b.numbers.length - a.numbers.length || a.extras.length - b.extras.length);
    const label =
      twins[0]?.tag ?? versionLabel((await look(ref, digest, arch, true).catch(() => undefined))?.labels ?? {});
    if (label) cache.set(key, label);
    return label;
  };

  const ceiling = async (
    ref: ImageRef,
    top: readonly Candidate[],
    tags: readonly string[],
  ): Promise<number[] | undefined> => {
    if (ref.host === HUB) {
      const page = await newestOnHub(ref);
      const latest = page.find(({ name }) => name === 'latest');
      if (!latest?.digest) return undefined;
      const twins = page
        .filter(({ digest }) => digest === latest.digest)
        .flatMap(({ name }) => [numbersOf(name) ?? []]);
      return twins.sort((a, b) => b.length - a.length).find(({ length }) => length > 1);
    }
    const digest = await oci.digest(ref, 'latest').catch(() => null);
    if (!digest) return undefined;
    const known = new Set(tags);
    for (const { version } of top.slice(0, 3)) {
      const bare = [`${version.lead}${version.numbers.join('.')}`, version.tag].find((tag) => known.has(tag));
      if (bare && (await oci.digest(ref, bare).catch(() => null)) === digest) return version.numbers;
    }
    return undefined;
  };

  const headOf = (numbers: readonly number[]) => numbers.slice(0, 2);
  const cap = (list: Candidate[], limit: number[] | undefined) => {
    if (!limit) return list;
    const under = list.filter(({ version }) => compareNumbers(headOf(version.numbers), headOf(limit)) <= 0);
    return under.length ? under : list;
  };
  const isAbove = (candidate: Candidate, limit?: number[]) =>
    Boolean(limit && compareNumbers(headOf(candidate.version.numbers), headOf(limit)) > 0);

  const imagesFor = async (
    wanted: Wanted,
    tag: string,
  ): Promise<{ images: OfferImage[]; infos: ImageInfo[] } | undefined> => {
    const [arch] = wanted.archs;
    const infos: ImageInfo[] = [];
    const images: OfferImage[] = [];
    for (const { ref, source, digest } of wanted.images) {
      const info = await look(ref, tag, arch, true).catch((fault) => {
        if (missing(fault)) return undefined;
        throw fault;
      });
      if (!info) return undefined;
      infos.push(info);
      images.push({
        source,
        tag,
        digest: info.digest,
        image: writeRef({ host: ref.host, path: ref.path, tag, ...(ref.digest && digest && { digest: info.digest }) }),
        archs: [...new Set(info.builds.map((build) => build.arch).filter(Boolean))],
        download: info.builds.find((build) => build.arch === arch)?.size ?? info.builds[0]?.size ?? null,
      });
    }
    return { images, infos };
  };
  const fitsAll = (images: readonly OfferImage[], archs: readonly string[]) =>
    images.every(
      (image) => !image.archs.length || archs.every((arch) => arch === 'other' || image.archs.includes(arch)),
    );

  const reposFor = (ref: ImageRef, infos: readonly ImageInfo[]) => {
    const label = infos.map(({ labels }) => sourceLabel(labels)).find(Boolean);
    const guess = ref.host === 'ghcr.io' || ref.host === 'codeberg.org';
    const host = ref.host === 'ghcr.io' ? 'github.com' : ref.host;
    return [
      ...new Set(
        [knownRepo(ref.path), label, guess ? `https://${host}/${ref.path}` : undefined].filter(
          (one) => one !== undefined,
        ),
      ),
    ];
  };

  const offerFor = async (
    wanted: Wanted,
    candidates: readonly Candidate[],
    lane: Lane,
    before: ImageInfo | undefined,
    { policy, rule, limit, old }: { policy: UpdatePolicy; rule?: KnownRule; limit?: number[]; old?: Found | null },
  ): Promise<Offer | undefined> => {
    let blocked: Offer | undefined;
    for (const candidate of candidates.slice(0, triesPerLane)) {
      const { tag, size } = candidate;
      const found = await imagesFor(wanted, tag);
      if (!found) continue;
      const { images, infos } = found;
      const [info] = infos as [ImageInfo];
      if (lane === 'major' && before?.releasedAt && info.releasedAt && info.releasedAt < before.releasedAt - DAY)
        continue;
      const repos = reposFor(wanted.images[0]!.ref, infos);
      const answer = await notes
        .read({ repos, from: wanted.tag, to: tag, pre: policy.pre ?? false })
        .catch((): NotesAnswer | undefined => undefined);
      if (answer?.preview && !policy.pre && !candidate.version.preview && parseTag(wanted.tag).kind === 'version')
        continue;
      const [installed, available] = showStep(wanted.tag, tag);
      const known = old?.offers.find((offer) => offer.tag === tag && offer.lane === lane);
      const offer: Offer = {
        lane,
        size,
        tag,
        installed,
        available,
        releasedAt:
          answer?.at && info.releasedAt
            ? Math.min(answer.at, info.releasedAt)
            : (info.releasedAt ?? answer?.at ?? null),
        seenAt: known?.seenAt ?? now(),
        images,
        notes: answer?.notes ?? null,
        ...((answer?.repo ?? repos[0]) && { repo: answer?.repo ?? repos[0] }),
        lostEnv: before?.deep && info.deep ? before.env.filter((name) => !info.env.includes(name)) : [],
        aboveLatest: isAbove(candidate, limit),
        ...(rule && { docs: rule.docs, lastFirst: rule.last === true && lane === 'major' }),
        ...(rule?.oneway && {
          oneway: rule.oneway === 'every' || (rule.oneway === 'minor' ? size !== 'patch' : size === 'major'),
        }),
      };
      if (fitsAll(images, wanted.archs)) return offer;
      blocked ??= offer;
    }
    return blocked;
  };

  const rebuilt = async (wanted: Wanted, old?: Found | null): Promise<Offer | undefined> => {
    const [arch] = wanted.archs;
    const changed: RunningImage[] = [];
    for (const image of wanted.images) {
      if (!image.digest) continue;
      const digest = await digestOf(image.ref, image.tag);
      if (!digest || digest === image.digest) continue;
      const info = await look(image.ref, digest, arch).catch(() => undefined);
      if (!info?.builds.some((build) => build.digest === image.digest)) changed.push(image);
    }
    const [first] = changed;
    if (!first) return undefined;
    const found = await imagesFor({ ...wanted, images: changed }, first.tag);
    if (!found) return undefined;
    const { images, infos } = found;
    const [info] = infos as [ImageInfo];
    const [from, to] = [await nameFor(first.ref, first.digest!, arch), await nameFor(first.ref, info.digest, arch)];
    const moved = from && to && from !== to;
    const repos = reposFor(first.ref, infos);
    const answer = moved ? await notes.read({ repos, from, to, pre: true }).catch(() => undefined) : undefined;
    const size = moved ? pick({ tag: from, tags: [to], pre: true }) : undefined;
    const step: [string, string] = moved ? showStep(from, to) : [showDigest(first.digest!), showDigest(info.digest)];
    const rule = knownRule(first.ref.path);
    const jump = (size?.major[0] ?? size?.small[0])?.size ?? 'build';
    const known = old?.offers.find((offer) => offer.images[0]?.digest === info.digest);
    return {
      lane: jump === 'major' ? 'major' : 'small',
      size: jump,
      tag: first.tag,
      installed: step[0],
      available: step[1],
      releasedAt: info.releasedAt ?? answer?.at ?? null,
      seenAt: known?.seenAt ?? now(),
      images,
      notes: answer?.notes ?? null,
      ...((answer?.repo ?? repos[0]) && { repo: answer?.repo ?? repos[0] }),
      lostEnv: [],
      aboveLatest: false,
      ...(rule && { docs: rule.docs }),
      ...(rule?.oneway && {
        oneway:
          rule.oneway === 'every' ||
          (rule.oneway === 'minor' ? jump !== 'patch' && jump !== 'build' : jump === 'major'),
      }),
    };
  };

  const retiredBy = async (ref: ImageRef, repo?: string): Promise<Found['retired']> => {
    const successor = successorOf(ref.path);
    if (successor) return { text: 'Replaced', note: successor };
    const page = ref.host === HUB ? await aboutOnHub(ref) : undefined;
    if (page) return page;
    const facts = repo ? await notes.facts(repo) : undefined;
    return facts?.archived ? { text: 'Archived', note: repo!.replace(/^https?:\/\//, '') } : undefined;
  };
  const aboutOnHub = async (ref: ImageRef): Promise<Found['retired']> => {
    const key = `about ${ref.path}`;
    const old = cache.get<{ retired?: Found['retired'] }>(key, 7 * DAY);
    if (old) return old.retired;
    const retired = await hub.retired(ref).catch(() => undefined);
    cache.set(key, retired ? { retired } : {});
    return retired;
  };

  const image = async (wanted: Wanted, policy: UpdatePolicy, old?: Found | null): Promise<Found> => {
    const [first] = wanted.images as [RunningImage];
    const { ref, tag } = first;
    const parsed = parseTag(tag);
    const rule = knownRule(ref.path);
    const [arch] = wanted.archs;
    const engine = engineOf(ref);
    const steps = rule?.steps ?? (engine?.move === 'steps' ? 'major' : undefined);
    const offers: Offer[] = [];
    let installed = showVersion(tag);
    let floating = parsed.kind === 'moving';
    let repo = old?.print === wanted.print ? old.repo : undefined;

    if (parsed.kind === 'version') {
      const lists = await Promise.all(wanted.images.map((one) => tagsOf(one.ref, tag)));
      const shared = lists.slice(1).map((list) => new Set(list));
      const tags = lists[0]!.filter((one) => shared.every((list) => list.has(one)));
      const picked = pick({
        tag,
        tags,
        pre: policy.pre ?? false,
        pin: policy.pin || rule?.stay || false,
        ...(steps && { steps }),
      });
      floating = picked.floating;
      const any = [...picked.major.slice(0, 2), ...picked.small.slice(0, 2)];
      const limit = any.length && !policy.pre && !parsed.preview ? await ceiling(ref, any, tags) : undefined;
      const before = any.length ? await look(ref, first.digest ?? tag, arch, true).catch(() => undefined) : undefined;
      const options = { policy, ...(rule && { rule }), ...(limit && { limit }), old: old ?? null };
      const small = await offerFor(wanted, cap(picked.small, limit), 'small', before, options);
      const major = await offerFor(wanted, cap(picked.major, limit), 'major', before, options);
      offers.push(...[small, major].filter((offer) => offer !== undefined));
      repo = offers[0]?.repo ?? repo;
    }
    if (floating || (parsed.kind === 'version' && ref.digest)) {
      const fresh = offers.some(({ lane }) => lane === 'small') ? undefined : await rebuilt(wanted, old);
      if (fresh) offers.unshift(fresh);
      if (parsed.kind === 'moving' && first.digest) {
        const name = fresh?.installed ?? (await nameFor(ref, first.digest, arch));
        installed = name ? showVersion(name) : showDigest(first.digest);
      }
      repo = fresh?.repo ?? repo;
    }
    const held =
      parsed.kind === 'commit'
        ? 'Tag without a version number'
        : parsed.kind === 'moving' && wanted.images.every(({ digest }) => !digest)
          ? 'Image digest unknown'
          : undefined;
    const retired = await retiredBy(ref, repo ?? knownRepo(ref.path));
    return {
      print: wanted.print,
      installed,
      offers,
      tracking: parsed.kind === 'moving' ? 'digest' : 'version',
      ...(repo && { repo }),
      ...(held && { held }),
      ...(retired && { retired }),
    };
  };

  const chart = async (wanted: Wanted, policy: UpdatePolicy, old?: Found | null): Promise<Found> => {
    const { tag } = wanted;
    const empty: Found = { print: wanted.print, installed: showVersion(tag), offers: [], tracking: 'version' };
    if (!wanted.chart || !tag) return { ...empty, held: 'Chart version unknown' };
    const { name } = wanted.chart;
    const key = `chart-source ${name}`;
    const address = wanted.chart.address || cache.get<string>(key, 30 * DAY) || (await findChart(name, tag));
    if (!address) return { ...empty, held: 'Chart repository unknown' };
    if (!wanted.chart.address) cache.set(key, address);
    const ref = parseChart(name, address);
    const markKey = `chart ${address} ${name}`;
    const known = old?.print === wanted.print ? cache.get<string>(markKey) : undefined;
    const list = ref && (await charts.list(ref, known));
    if (list === 'same') return old!;
    if (!list?.versions.length) return { ...empty, held: 'Chart not found in its repository' };
    const rule = knownRule(name);
    const picked = pick({
      tag,
      tags: list.versions,
      pre: policy.pre ?? false,
      pin: policy.pin ?? false,
      ...(rule?.steps && { steps: rule.steps }),
    });
    const now_ = await list.read(tag).catch(() => undefined);
    const offers: Offer[] = [];
    let repo: string | undefined;
    for (const lane of ['small', 'major'] as const) {
      for (const candidate of picked[lane].slice(0, triesPerLane)) {
        const info = await list.read(candidate.tag).catch(() => undefined);
        if (!info || (info.preview && !policy.pre)) continue;
        const apps = now_?.appVersion && info.appVersion && now_.appVersion !== info.appVersion;
        const query = { repos: info.links, pre: policy.pre ?? false };
        const answer =
          (apps
            ? await notes.read({ ...query, from: now_.appVersion!, to: info.appVersion! }).catch(() => undefined)
            : undefined) ?? (await notes.read({ ...query, from: tag, to: candidate.tag }).catch(() => undefined));
        const [installed, available] = showStep(tag, candidate.tag);
        const known = old?.offers.find((offer) => offer.tag === candidate.tag);
        repo ??= answer?.repo ?? info.links[0];
        const own = info.changes.map((text) => text.replace(/^(\w+): (\w+(\([^)]*\))?!?: )?/, '').trim());
        offers.push({
          lane,
          size: candidate.size,
          tag: candidate.tag,
          installed,
          available,
          releasedAt: info.createdAt,
          seenAt: known?.seenAt ?? now(),
          images: [],
          chart: { version: candidate.tag, ...(info.kube && { kube: info.kube }) },
          notes:
            answer?.notes ??
            (own.length
              ? {
                  text: own.slice(0, 8),
                  releases: 1,
                  signals: { breaking: [], fixes: info.security ? [''] : [], data: false, rights: false, settings: [] },
                }
              : null),
          ...((answer?.repo ?? info.links[0]) && { repo: answer?.repo ?? info.links[0] }),
          lostEnv: [],
          aboveLatest: false,
          ...(rule && { docs: rule.docs, lastFirst: rule.last === true && lane === 'major' }),
          ...(rule?.oneway && {
            oneway:
              rule.oneway === 'every' ||
              (rule.oneway === 'minor' ? candidate.size !== 'patch' : candidate.size === 'major'),
          }),
        });
        break;
      }
    }
    const newest = await list.read(list.versions[0]!).catch(() => undefined);
    if (list.mark) cache.set(markKey, list.mark);
    return {
      ...empty,
      offers,
      ...(repo && { repo }),
      ...(newest?.deprecated && { retired: { text: 'Deprecated', note: name } }),
    };
  };

  return {
    async check(wanted: Wanted, policy: UpdatePolicy, old?: Found | null): Promise<Found> {
      if (wanted.type === 'chart') return chart(wanted, policy, old);
      try {
        return await image(wanted, policy, old);
      } catch (fault) {
        if (!missing(fault)) throw fault;
        const { ref } = wanted.images[0]!;
        const known = old && !old.held && old.print === wanted.print;
        const since = old?.missing ?? (known || knownRepo(ref.path) ? now() : undefined);
        const gone = since !== undefined && now() - since >= DAY;
        return {
          print: wanted.print,
          installed: old?.print === wanted.print ? old.installed : showVersion(wanted.tag),
          offers: [],
          tracking: parseTag(wanted.tag).kind === 'moving' ? 'digest' : 'version',
          held: 'Not found in the registry',
          ...(since !== undefined && { missing: since }),
          ...(gone && { retired: { text: 'Removed', note: sourceOf(ref) } }),
        };
      }
    },
  };
};
export type Tracker = ReturnType<typeof createTracker>;
