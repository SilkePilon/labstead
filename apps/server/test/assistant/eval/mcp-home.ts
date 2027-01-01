import { createAdaptorServer } from '@hono/node-server';
import { createMcpModule } from '../../../src/mcp/index.ts';
import { createHome } from '../home.ts';
import { fillMore } from './data.ts';

const home = createHome();
fillMore(home);
home.agent('coder', 'full');
await createMcpModule(home).start!(home);
createAdaptorServer({ fetch: home.api.routes.fetch }).listen(17456, '127.0.0.1', () => console.log('ready'));
setTimeout(() => process.exit(0), 90_000);
process.on('SIGTERM', () => {
  console.log(JSON.stringify(home.acted));
  process.exit(0);
});
