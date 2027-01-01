import { afterAll, beforeAll, describe } from 'vitest';
import { type Cable, createApps, findLab, type Lab, layCable } from './lab.ts';
import { Site } from './site.ts';

export interface Home {
  site: Site;
  cable: Cable;
  lab: Lab;
  apps: ReturnType<typeof createApps>;
}
export const withLab = async (
  name: string,
  prepare: (apps: Home['apps']) => Promise<void>,
  tests: (home: Home) => void,
) => {
  const lab = await findLab();
  if (typeof lab === 'string') {
    describe.skip(`${name}. ${lab}`, () => tests({} as Home));
    return;
  }
  describe(name, () => {
    const home = { lab, apps: createApps(name.replace(/\W+/g, '-')) } as Home;
    beforeAll(async () => {
      await home.apps.clear();
      await prepare(home.apps);
      home.cable = await layCable(lab.api);
      home.site = new Site(`tcp://127.0.0.1:${home.cable.port}`);
      await home.site.open();
      await home.site.connect();
    });
    afterAll(async () => {
      await home.site?.close();
      await home.cable?.close();
      await home.apps.clear();
    });
    tests(home);
  });
};
