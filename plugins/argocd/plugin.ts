import { app, definePlugin, gitops, part, text } from '@labstead/sdk';
import { differences, pause, refresh, resume, sync, undo } from './src/act.ts';
import { collectors, watch } from './src/collect.ts';
import { ready } from './src/store.ts';

export default definePlugin({
  id: 'argocd',
  name: 'Argo CD',
  version: '0.1.0',
  what: 'Apps that Argo CD keeps the same as git',
  about:
    'Shows what is out of sync and why, links every app to its files in git, and syncs or rolls back. Uses the Kubernetes connection, so no login is needed.',
  group: 'Code',
  popular: 32,
  logo: 'argo-cd',
  needs: 'kubernetes',
  sees: [part],
  provides: { gitops, app },
  finds: { images: ['argoproj/argocd', 'argoproj/argo-cd'], charts: ['argo-cd'] },
  connect: {
    test: async (lab) => {
      const apps = await ready(lab);
      return { name: 'Argo CD', about: `${apps.length} apps` };
    },
  },
  collect: collectors,
  watch,
  actions: {
    sync: { on: 'gitops', timeout: '20m', run: sync },
    refresh: { on: 'gitops', timeout: '2m', run: refresh },
    undo: { on: 'gitops', timeout: '20m', run: undo },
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
    differences: {
      what: 'Which parts of a GitOps app differ from git or are not healthy',
      on: 'gitops',
      output: { kind: text(), name: text(), namespace: text(), state: text() },
      list: true,
      run: (lab, { item }) => differences(lab, item!),
    },
  },
});
