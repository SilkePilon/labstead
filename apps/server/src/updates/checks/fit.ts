import { inRange } from '../versions/range.ts';
import type { Check, Finding } from './types.ts';
import { listText, plural, sizeText } from './words.ts';

const missingFor = (archs: readonly string[], arch?: string) =>
  Boolean(arch && arch !== 'other' && archs.length && !archs.includes(arch));

export const compatibility: Check = {
  id: 'compatibility',
  weight: 95,
  run({ offer, reported }, { machines, others, platform }) {
    const base = { icon: 'cpu', name: 'Compatibility' };
    const range = offer?.chart?.kube;
    if (range && platform?.version && !inRange(platform.version, range))
      return {
        ...base,
        value: `Requires Kubernetes ${range.replace(/-0\b/g, '').replace(/^>=\s*/, '')}`,
        note: `${platform.version.replace(/^v/, '').replace(/[+-].*$/, '')} installed`,
        result: 'stop',
        needs: ['build'],
        verdict: 'Newer Kubernetes required',
      };
    if (reported || !offer?.images.length) return undefined;
    const common = offer.images
      .map(({ archs }) => archs)
      .reduce((all, archs) =>
        all.length && archs.length ? all.filter((arch) => archs.includes(arch)) : all.concat(archs),
      );
    const stuck = machines.find(({ arch }) => offer.images.some(({ archs }) => missingFor(archs, arch)));
    if (!stuck) {
      const known = common.filter((arch) => ['amd64', 'arm64', 'arm'].includes(arch));
      return { ...base, value: 'Supported', ...(known.length && { note: listText([...new Set(known)]) }) };
    }
    const place = others.find(({ arch }) => arch && offer.images.every(({ archs }) => archs.includes(arch)));
    return {
      ...base,
      value: `No ${stuck.arch} image`,
      note: `Runs on ${stuck.name}`,
      result: 'stop',
      needs: ['build'],
      verdict: 'No compatible build',
      ...(place && { move: { machine: place.id, name: place.name } }),
    };
  },
};

export const download: Check = {
  id: 'download',
  weight: 50,
  run({ offer, reported }, { machines }) {
    const sizes = offer?.images.map((image) => image.download);
    const size =
      reported?.download ??
      (sizes?.length && sizes.every((one) => one !== null) ? sizes.reduce((sum, one) => sum! + one!, 0) : null);
    if (!size) return undefined;
    const base = { icon: 'download', name: 'Download size', value: sizeText(size) };
    const full = machines.find(
      ({ diskSize, diskUsed }) => diskSize !== undefined && diskUsed !== undefined && diskSize - diskUsed < size * 3,
    );
    if (full)
      return {
        ...base,
        note: `${sizeText(Math.max(0, full.diskSize! - full.diskUsed!))} free on ${full.name}`,
        result: 'stop',
        verdict: 'Not enough free space',
      };
    return { ...base, ...(machines.length > 1 && { note: 'Per machine' }) };
  },
};

export const configuration: Check = {
  id: 'configuration',
  weight: 65,
  run({ notes, offer }, { setup }) {
    const used = new Set(setup?.setup.variables?.map(({ name }) => name));
    if (!used.size) return undefined;
    const base = { icon: 'sliders', name: 'Configuration' };
    const named = (notes?.signals.settings ?? []).filter(({ name }) => used.has(name));
    const lost = (offer?.lostEnv ?? []).filter((name) => used.has(name) && !named.some((one) => one.name === name));
    const replace = named.filter(({ change }) => change !== 'changed');
    const all = [
      ...replace.map(({ name }) => name),
      ...lost,
      ...named.filter(({ change }) => change === 'changed').map(({ name }) => name),
    ];
    if (!all.length) return { ...base, value: 'No changes', note: `${plural(used.size, 'option')} checked` };
    const files = replace.length > 0;
    return {
      ...base,
      value: files ? `${plural(replace.length, 'option')} to replace` : `${plural(all.length, 'option')} affected`,
      note: all.slice(0, 2).join(', '),
      result: 'look',
      needs: [files ? 'files' : 'config'],
      verdict: files ? 'File changes required' : 'Configuration changes',
    };
  },
};

export const sessions: Check = {
  id: 'sessions',
  weight: 5,
  run: (_, { streams }) =>
    streams
      ? {
          icon: 'play',
          name: 'Active streams',
          value: plural(streams, 'stream'),
          note: 'Installs on idle',
          needs: ['sessions'],
        }
      : undefined,
};

export const condition: Check = {
  id: 'condition',
  weight: 55,
  run: ({ type }, { app }) =>
    app?.state === 'down' && type === 'app'
      ? {
          icon: 'activity',
          name: 'Current state',
          value: 'Down',
          ...(app.problem && { note: app.problem }),
          result: 'look',
          verdict: 'App is down',
        }
      : undefined,
};

export const order: Check = {
  id: 'order',
  weight: 85,
  run({ id, offer, tracked, reported }, { siblings }): Finding | undefined {
    const first = offer?.lastFirst
      ? siblings.find((one) => one.tracked === tracked && one.id !== id && one.lane === 'small')
      : reported?.after
        ? siblings.find((one) => one.reported?.id === reported.after)
        : undefined;
    if (!first) return undefined;
    return {
      icon: 'next',
      name: 'Order',
      value: `Requires ${first.target.name} ${first.available}`,
      result: 'stop',
      after: first.id,
      verdict: `Requires ${first.available} first`,
    };
  },
};
