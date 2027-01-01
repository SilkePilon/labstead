import type { Guide } from '@labstead/sdk';
import { expect, test } from 'vitest';
import { agentPrompt } from '../src/plugins/agent-prompt';

const guide: Guide = {
  get: 'Set up API',
  steps: ['Turn on the *API* of Traefik, and port 8080 in the home network only', 'Check `/api/version`'],
  access: 'Read only',
  commands: [{ label: 'Docker', text: '--api.insecure=true' }],
  docs: 'https://doc.traefik.io/traefik/operations/api/',
};
const around = { name: 'Traefik', product: 'Labstead', fields: ['Address', 'User'] };

test('has the steps, the settings, the rules and the fields', () => {
  const text = agentPrompt(guide, around);
  expect(text).toContain('Connect Traefik to Labstead, a dashboard for a homelab. The part to prepare: set up API.');
  expect(text).toContain(
    '1. Turn on the "API" of Traefik, and port 8080 in the home network only\n2. Check `/api/version`',
  );
  expect(text).toContain('## Docker\n```\n--api.insecure=true\n```');
  expect(text).toContain('wait for approval before changing anything');
  expect(text).toContain('Do not print passwords, tokens or keys');
  expect(text).toContain('these fields of Labstead: Address, User.');
  expect(text).toContain(guide.docs);
  expect(text).not.toContain('# This setup');
});

test('says where it runs, and that files in Git come first', () => {
  const text = agentPrompt(guide, {
    ...around,
    address: 'http://192.0.2.10:8080',
    app: {
      ...{ space: 'kube-system', image: 'traefik', version: '3.6.1', chart: 'traefik', chartVersion: '37.1.0' },
      ...{ repo: 'https://git.example/alex/lab', repoPath: 'apps/traefik', gitops: 'traefik' },
    },
    platform: { name: 'Kubernetes', type: 'cluster', version: 'v1.35.5+k3s1' },
    machines: ['mini', 'pi'],
  });
  expect(text).toContain(
    '- Traefik runs on Kubernetes v1.35.5+k3s1, in kube-system, installed from the chart traefik 37.1.0.',
  );
  expect(text).toContain(
    '- Files in Git: https://git.example/alex/lab, folder apps/traefik. Change it there, not in the cluster itself',
  );
  expect(text).toContain('- Machines: mini, pi');
  expect(text).toContain('- Address: http://192.0.2.10:8080');
});
