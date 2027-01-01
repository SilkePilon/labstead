import manifest from '../package.json' with { type: 'json' };

export const product = {
  id: 'labstead',
  name: 'Labstead',
  prefix: 'LABSTEAD_',
  version: manifest.version,
};
