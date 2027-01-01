import { app, definePlugin, flag, gitops, part, rows, text } from '@labstead/sdk';
import { pause, refresh, resume, sync, updater } from './src/act.ts';
import { collectors, watch } from './src/collect.ts';
import { items, ready } from './src/store.ts';

export default definePlugin({
  id: 'flux',
  name: 'Flux',
  version: '0.1.0',
  what: 'Apps that Flux keeps the same as git',
  about:
    'Shows every Kustomization and Helm release with its state, links apps to their files in git, and syncs or pauses them. Uses the Kubernetes connection.',
  group: 'Code',
  popular: 28,
  logo: 'flux-cd',
  needs: 'kubernetes',
  sees: [part],
  provides: { gitops, app },
  finds: { images: ['fluxcd/kustomize-controller', 'fluxcd/helm-controller'] },
  connect: {
    test: async (lab) => {
      await ready(lab);
      return { name: 'Flux', about: `${items().length} GitOps apps` };
    },
  },
  collect: collectors,
  watch,
  actions: {
    sync: { on: 'gitops', timeout: '20m', run: sync },
    refresh: { on: 'gitops', timeout: '3m', run: refresh },
    pause: {
      on: 'gitops',
      name: 'Pause automatic sync',
      icon: 'pause',
      permission: 'change',
      busy: 'Pausing…',
      done: 'Paused',
      run: pause,
    },
    resume: {
      on: 'gitops',
      name: 'Resume automatic sync',
      icon: 'play',
      permission: 'change',
      busy: 'Resuming…',
      done: 'Resumed',
      run: resume,
    },
  },
  questions: {
    updater: {
      what: 'Whether Flux image automation installs updates by itself',
      output: { active: flag(), facts: rows({ icon: text(), text: text() }) },
      run: updater,
    },
  },
});
