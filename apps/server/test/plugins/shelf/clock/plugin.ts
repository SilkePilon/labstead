import { definePlugin, stat } from '@labstead/sdk';

export default definePlugin({
  id: 'clock',
  name: 'Clock',
  what: 'Counts runs',
  about: 'A plugin without a connection.',
  group: 'Other',
  icon: 'clock',
  provides: { stat },
  collect: {
    runs: {
      every: '1s',
      gives: ['stat'],
      run: async (lab) => {
        const runs = ((await lab.keep.get<number>('runs')) ?? 0) + 1;
        await lab.keep.set('runs', runs);
        return { stat: { id: 'runs', name: 'Runs', value: runs } };
      },
    },
  },
});
