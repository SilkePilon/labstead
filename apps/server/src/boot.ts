import type { Boot, Look } from '@labstead/protocol';
import { SITE } from './auth/index.ts';
import type { Alerts } from './core.ts';
import { logCommand } from './db/kept.ts';
import type { Foundation } from './foundation.ts';
import { visitOf } from './http/visit.ts';

const pushKey = (core: Foundation) => {
  const alerts = Object.getOwnPropertyDescriptor(core, 'alerts')?.value as Alerts | undefined;
  return alerts?.pushKey?.() ?? null;
};

export const createBoot =
  (core: Foundation, kept: boolean) =>
  async (request: Request): Promise<Boot> => {
    const { config, settings, auth } = core;
    const visit = visitOf(request, config);
    const now = settings.get();
    const look: Look = { name: now.name, accent: now.look.accent, ground: now.look.ground };
    const place = { secure: visit.secure, passkeys: visit.passkeys, base: visit.base, kept, look };
    const who = await core.api.who(request);
    const { state, code, ways, provider } = auth.state(visit, who);
    if (state === 'claim') return { ...place, state, code, log: code ? logCommand() : null };
    if (state === 'login' || !who) return { ...place, state: 'login', ways, provider };
    if (state === 'address') return { ...place, state, host: visit.host, me: who.me };
    return {
      ...place,
      state,
      me: who.me,
      site: SITE,
      sites: [{ id: SITE, name: now.name, online: true }],
      settings: now,
      boards: core.boards.seen(who),
      catalog: core.plugins.catalog(),
      actions: core.tasks.offers(),
      plugins: core.plugins.states(),
      version: config.version,
      build: config.build,
      demo: config.demo !== null,
      push: pushKey(core),
    };
  };
