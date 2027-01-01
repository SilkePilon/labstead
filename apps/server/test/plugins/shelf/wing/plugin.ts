import { app, definePlugin, gitops, machine } from '@labstead/sdk';

export default definePlugin({
  id: 'wing',
  name: 'Wing',
  what: 'Adds to house',
  about: 'Uses the connection of House.',
  group: 'Cluster',
  icon: 'layers',
  needs: 'house',
  sees: [machine],
  provides: { app, gitops },
  collect: {
    files: {
      every: '30s',
      details: true,
      gives: ['app'],
      run: async (lab) => ({
        app: (await lab.get('/files')).map(({ id, file }: { id: string; file: string }) => ({ id, file })),
      }),
    },
    kernels: {
      every: '1m',
      gives: ['gitops'],
      run: async (lab) => {
        const list = [];
        for (const host of await lab.items(machine, { can: 'run' })) {
          const faultOf = (error: { code?: string }) => `fault ${error.code}`;
          const out = await lab.run(host.id, 'uname -r').then((result) => result.out, faultOf);
          let streamed = '';
          try {
            for await (const chunk of lab.stream(host.id, 'uname -r')) if ('out' in chunk) streamed += chunk.out;
          } catch (error) {
            streamed = faultOf(error as { code?: string });
          }
          list.push({
            id: host.id,
            name: `On ${host.name}`,
            state: 'synced' as const,
            app: 'web',
            path: `${out}, ${streamed}`,
          });
        }
        return { gitops: list };
      },
    },
  },
});
