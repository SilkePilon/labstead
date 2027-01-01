import { createAlerts } from './alerts/index.ts';
import { assistantOf, createAssistant } from './assistant/index.ts';
import { createChecks } from './checks/index.ts';
import { createDiscovery } from './discovery/index.ts';
import { createChanges, createRepos } from './git/index.ts';
import { createIcons } from './icons/index.ts';
import { createItems } from './items/index.ts';
import { createLogs } from './logs/index.ts';
import { createMcpModule } from './mcp/index.ts';
import { createPlugins } from './plugins/index.ts';
import { Problem } from './problem.ts';
import { createSeries } from './series/index.ts';
import { createSpace } from './space/index.ts';
import type { ModuleMaker, PartList } from './start.ts';
import { createStore } from './store/index.ts';
import { createTasks } from './tasks/index.ts';
import { createTerminal } from './terminal/index.ts';
import { createUpdates } from './updates/index.ts';

export const parts: PartList = {
  items: (core) => createItems(core),
  plugins: (core) => createPlugins(core),
  tasks: createTasks,
  series: createSeries,
  alerts: createAlerts,
  logs: createLogs,
  checks: (core) => createChecks(core),
  repos: createRepos,
  changes: createChanges,
};
export const modules: ModuleMaker[] = [
  (core) => createAssistant(core),
  createMcpModule,
  (core) => createSpace(core),
  (core) => createStore(core),
  createTerminal,
  (core) => createDiscovery(core),
  (core) => createIcons(core),
  (core) =>
    createUpdates(core, {
      mend(input) {
        const assistant = assistantOf(core);
        if (!assistant) throw new Problem(409, 'assistant', 'The assistant is not available');
        return assistant.mend(input);
      },
    }),
];
