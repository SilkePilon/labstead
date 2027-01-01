import { engineOf } from '../engines.ts';
import { compareNumbers, parseTag } from '../versions/tag.ts';
import type { Check } from './types.ts';
import { about, median, plural, sentence, sizeText } from './words.ts';

export const security: Check = {
  id: 'security',
  weight: 10,
  run({ notes, reported }) {
    const fixes = reported?.fixes ?? notes?.signals.fixes.length ?? 0;
    const severity = reported?.severity ?? notes?.signals.severity;
    const packages = reported?.packages?.filter((one) => one.security).length ?? 0;
    const count = fixes || packages;
    if (!count) return undefined;
    return {
      icon: 'shield',
      name: 'Security',
      value: plural(count, 'fix', 'fixes'),
      ...(severity && { note: `${sentence(severity)} severity` }),
      needs: ['security'],
    };
  },
};

export const breaking: Check = {
  id: 'breaking',
  weight: 60,
  run({ notes, size, type }) {
    if (type !== 'app' && type !== 'chart') return undefined;
    const base = { icon: 'alert', name: 'Breaking changes' };
    const count = notes?.signals.breaking.length ?? 0;
    if (count)
      return {
        ...base,
        value: plural(count, 'change'),
        note: 'In the release notes',
        result: 'look',
        needs: ['breaking'],
        verdict: 'Breaking changes',
      };
    if (notes) return { ...base, value: 'None', note: 'In the release notes' };
    if (size === 'build') return undefined;
    return size === 'major'
      ? { ...base, value: 'Unknown', note: 'No release notes', result: 'look', verdict: 'No release notes' }
      : { ...base, value: 'Unknown', note: 'No release notes' };
  },
};

export const permissions: Check = {
  id: 'permissions',
  weight: 40,
  run: ({ notes }) =>
    notes?.signals.rights
      ? {
          icon: 'userkey',
          name: 'Permissions',
          value: 'Changed',
          note: 'In the release notes',
          result: 'look',
          needs: ['rights'],
          verdict: 'Permission changes',
        }
      : undefined,
};

const databaseStep = (installed: string, available: string, part: 1 | 2) => {
  const [from, to] = [parseTag(installed), parseTag(available)];
  if (from.kind !== 'version' || to.kind !== 'version') return false;
  return compareNumbers(from.numbers.slice(0, part), to.numbers.slice(0, part)) !== 0;
};

export const database: Check = {
  id: 'database',
  weight: 80,
  run({ wanted, offer }, { move }) {
    const engine = wanted?.images[0] && engineOf(wanted.images[0].ref);
    if (!engine || !offer) return undefined;
    const base = { icon: 'database', name: 'Database' };
    if (!databaseStep(offer.installed, offer.available, engine.part ?? 1))
      return { ...base, value: 'Same data format', note: `${engine.name} ${offer.available}` };
    if (move?.obstacle)
      return {
        ...base,
        value: 'Cannot be moved',
        note: move.obstacle,
        result: 'stop',
        needs: ['data'],
        verdict: 'Data migration not possible',
        oneway: true,
      };
    if (move?.kind === 'postgres')
      return [
        {
          icon: 'move',
          name: 'Migration',
          value: 'Automatic',
          note: `${sizeText(move.size)} to a new folder`,
          result: 'look',
          needs: ['data'],
          verdict: 'Data migration required',
        },
        { icon: 'drive', name: 'Free space', value: 'Sufficient', note: `${sizeText(move.needed)} required` },
      ];
    if (engine.move === 'copy')
      return {
        ...base,
        value: 'Data migration',
        note: `${engine.name} ${offer.available} cannot read the current files`,
        result: 'stop',
        needs: ['data'],
        verdict: 'Data migration required',
        oneway: true,
      };
    return {
      ...base,
      value: engine.move === 'reads' ? 'New data format' : 'Upgrades the data',
      note: 'On the first start',
      result: 'look',
      needs: ['data'],
      verdict: 'Changes the database',
      oneway: true,
    };
  },
};

export const rollback = (oneway: boolean): Check => ({
  id: 'rollback',
  weight: 70,
  run({ notes, offer, reported, type }, { earlier, move }) {
    const base = { icon: 'undo', name: 'Rollback' };
    const said = notes?.signals.oneway;
    const no = (note: string) => ({
      ...base,
      value: 'Not supported',
      note,
      result: 'look' as const,
      needs: ['oneway' as const],
      verdict: 'No rollback',
      oneway: true,
    });
    if (oneway) return no('Changes the database');
    if (move?.kind === 'postgres')
      return {
        ...base,
        value: 'Loses new data',
        note: 'The old data is kept',
        result: 'look',
        verdict: 'Data migration required',
      };
    if (reported) {
      if (reported.undo === false) return no('Not offered by the system');
      return reported.undo ? { ...base, value: 'Supported' } : undefined;
    }
    if (offer?.oneway) return no('Documented by the project');
    if (said) return no('In the release notes');
    if (notes?.signals.data && type === 'app')
      return {
        ...base,
        value: 'Not confirmed',
        note: 'Data migration in the release notes',
        result: 'look',
        needs: ['data'],
        verdict: 'Changes the database',
      };
    const usual = median(earlier.flatMap(({ downtime }) => (downtime ? [downtime] : [])));
    return { ...base, value: 'Supported', ...(usual !== undefined && { note: about(usual) }) };
  },
});

export const retired: Check = {
  id: 'retired',
  weight: 90,
  run: ({ found }) =>
    found?.retired
      ? {
          icon: 'retired',
          name: 'Image',
          value: found.retired.text,
          ...(found.retired.note && { note: found.retired.note }),
          result: found.retired.text === 'Archived' ? 'look' : 'stop',
          needs: ['retired'],
          verdict: 'Image no longer maintained',
        }
      : undefined,
};

export const stability: Check = {
  id: 'stability',
  weight: 100,
  run({ available }, { earlier }) {
    const bad = earlier.find((one) => one.available === available && one.state !== 'installed' && !one.blameless);
    if (!bad) return undefined;
    return {
      icon: 'failed',
      name: 'Stability',
      value: 'Failed before',
      ...(bad.problem && { note: bad.problem }),
      result: 'stop',
      needs: ['outage'],
      verdict: 'Caused an outage',
    };
  },
};

export const knownIssues: Check = {
  id: 'issues',
  weight: 20,
  run(_, { issues }) {
    if (!issues) return undefined;
    const many = issues.open >= 10 && issues.last !== undefined && issues.open > issues.last * 2;
    return {
      icon: 'bug',
      name: 'Known issues',
      value: issues.open ? `${issues.open} open` : 'None reported',
      ...(issues.last !== undefined && { note: `${issues.last} in the previous release` }),
      ...(many && { result: 'look' as const, verdict: 'Many known issues' }),
    };
  },
};

export const channel: Check = {
  id: 'channel',
  weight: 30,
  run: ({ offer }) =>
    offer?.aboveLatest
      ? {
          icon: 'branch',
          name: 'Release channel',
          value: 'Newer than latest',
          note: 'The tag latest points to an older version',
          result: 'look',
          verdict: 'Newer than the recommended version',
        }
      : undefined,
};
