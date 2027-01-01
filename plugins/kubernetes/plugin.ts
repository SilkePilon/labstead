import {
  address,
  app,
  certificate,
  definePlugin,
  event,
  issue,
  job,
  machine,
  part,
  platform,
  route,
  secret,
  text,
  unused,
  update,
  volume,
} from '@labstead/sdk';
import { act } from './src/act/index.ts';
import { collectors, watch } from './src/collect.ts';
import { testConnection } from './src/connect.ts';
import { files, runner, terminal } from './src/exec/abilities.ts';
import { beside } from './src/exec/beside.ts';
import { logs } from './src/exec/logs.ts';
import { inspect } from './src/inspect.ts';
import { installer } from './src/install/index.ts';
import { afterSetup, applySetup, checkFiles } from './src/setup/apply.ts';
import { readFiles } from './src/setup/files.ts';
import { planSetup } from './src/setup/plan.ts';
import { readSetup, reveal } from './src/setup/read.ts';
import { updates } from './src/updates/index.ts';

export default definePlugin({
  id: 'kubernetes',
  name: 'Kubernetes',
  version: '0.1.0',
  what: 'Apps, pods and machines of a cluster',
  about:
    'Shows and controls every app, machine, volume and address of a cluster, and updates the cluster itself. Works with K3s, kubeadm, RKE2, k0s, MicroK8s, Talos and kind.',
  group: 'Cluster',
  popular: 40,
  logo: 'kubernetes',
  provides: { platform, machine, app, part, volume, job, route, certificate, event, issue, unused, update },
  platform: {
    order: 3,
    help: {
      role: {
        text: 'The service account may not read the cluster. {fault}',
        steps: [
          {
            text: 'Give it the role to read everything',
            copy: 'kubectl create clusterrolebinding labstead-view --clusterrole=view --serviceaccount=labstead:labstead',
          },
          { text: 'Machines and CPU need the role of the Helm chart. Its docs list every right' },
        ],
      },
      address: {
        text: 'The site does not run in a cluster',
        steps: [
          { text: 'On K3s, show the kubeconfig and paste it', copy: 'sudo cat /etc/rancher/k3s/k3s.yaml' },
          { text: 'On other clusters', copy: 'kubectl config view --raw --flatten --minify' },
        ],
      },
      missing: {
        text: 'No cluster was found',
        steps: [{ text: 'Paste a kubeconfig, or install the site in the cluster with its Helm chart' }],
      },
    },
  },
  rank: { machine: 40, app: 60, route: 30 },
  reach: [
    'update.k3s.io',
    'update.rke2.io',
    'dl.k8s.io',
    'docs.k0sproject.io',
    'api.snapcraft.io',
    'api.github.com',
    'github.com',
    'release-assets.githubusercontent.com',
  ],
  finds: [
    { inCluster: true },
    { ports: [6443, 16443], https: true, probe: { path: '/version', status: [200, 401, 403] } },
  ],
  connect: {
    via: 'kubernetes',
    optional: true,
    fields: {
      kubeconfig: secret({ label: 'Kubeconfig', optional: true }),
      context: text({ label: 'Context', optional: true, example: 'default' }),
      address: address({ label: 'API address', optional: true, example: 'https://10.0.0.10:6443' }),
      token: secret({ label: 'Token', optional: true }),
    },
    guide: {
      get: 'Find kubeconfig',
      steps: [
        'K3s: copy */etc/rancher/k3s/k3s.yaml* from a server',
        'Others: run *kubectl config view --raw --minify*',
        'Replace *127.0.0.1* in it with the address of the server',
      ],
      access: 'Everything the kubeconfig allows',
      why: 'A service account with fewer rights works too, see the documentation',
      wide: true,
      docs: 'https://kubernetes.io/docs/concepts/configuration/organize-cluster-access-kubeconfig/',
    },
    test: testConnection,
  },
  settings: {
    namespaces: text({
      optional: true,
      label: 'Namespaces',
      what: 'Only needed when the account may not list all namespaces. Separate with commas',
      example: 'media, tools',
    }),
    charts: text({
      optional: true,
      label: 'Chart repositories',
      what: 'For charts that were installed by hand with Helm, which does not keep the address',
      example: 'podinfo=oci://ghcr.io/stefanprodan/charts',
    }),
  },
  collect: collectors,
  watch,
  actions: {
    start: { on: 'app', timeout: '15m', run: act.start },
    stop: { on: ['app', 'job'], timeout: '15m', run: act.stop },
    restart: { on: ['app', 'part'], timeout: '15m', run: act.restart },
    remove: { on: ['part', 'volume', 'unused'], timeout: '10m', run: act.remove },
    debug: {
      name: 'Add debug container',
      what: 'For an image without a shell. The container stays until the pod restarts.',
      icon: 'bug',
      on: 'part',
      permission: 'shell',
      busy: 'Starting…',
      done: 'Added',
      timeout: '5m',
      run: act.debug,
    },
    run: { on: 'job', timeout: '1h', run: act.run },
    enable: { on: 'job', run: act.enable },
    disable: { on: 'job', run: act.disable },
    pauseApps: { on: 'machine', run: act.pauseApps },
    allowApps: { on: 'machine', run: act.allowApps },
    drain: { on: 'machine', timeout: '1h', run: act.drain },
    reboot: { on: 'machine', timeout: '1h', run: act.reboot },
    shutdown: { on: 'machine', timeout: '5m', run: act.shutdown },
    expand: { on: 'volume', when: { grows: [true] }, timeout: '15m', run: act.expand },
    renew: { on: 'certificate', timeout: '10m', run: act.renew },
  },
  logs,
  terminal,
  runner,
  files,
  setup: {
    on: ['app', 'part'],
    read: readSetup,
    plan: planSetup,
    apply: applySetup,
    after: afterSetup,
    reveal,
    files: readFiles,
    check: checkFiles,
  },
  installer,
  updates,
  beside,
  inspect: { on: ['app', 'part'], read: inspect },
});
