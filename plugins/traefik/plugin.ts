import { certificate, definePlugin, route } from '@labstead/sdk';
import { fields, readVersion } from './src/api.ts';
import { collectCertificates } from './src/certificates.ts';
import { collectRoutes } from './src/routes.ts';

const values = `ingressRoute:
  dashboard:
    enabled: true
    matchRule: Host(\`traefik.example.com\`)
    entryPoints: [websecure]`;

export default definePlugin({
  id: 'traefik',
  name: 'Traefik',
  what: 'Addresses of apps, requests and errors',
  about: 'Shows which address leads to which app, how it is protected, and its requests and errors.',
  group: 'Network',
  popular: 51,
  logo: 'traefik',
  provides: { route, certificate },
  rank: { route: 20 },
  finds: {
    images: ['traefik', 'ghcr.io/traefik/traefik', 'rancher/mirrored-library-traefik'],
    charts: ['traefik'],
    port: 8080,
    probe: { path: '/api/version', contains: '"Codename"' },
  },
  connect: {
    fields,
    basic: { user: '{user}', password: '{password}' },
    guide: {
      get: 'Set up API',
      steps: [
        'Turn on the *API* of Traefik, and port 8080 in the home network only',
        'In Kubernetes, give the dashboard an address with the values of the chart',
        'Enter a user and password when a *BasicAuth* middleware protects it',
        'Turn on *Prometheus* metrics to see requests and errors too',
      ],
      commands: [
        { label: 'Docker', text: '--api.insecure=true --metrics.prometheus=true' },
        { label: 'Values of the chart', text: values },
      ],
      access: 'Read only',
      docs: 'https://doc.traefik.io/traefik/operations/api/',
    },
    test: async (lab) => ({ name: 'Traefik', version: await readVersion(lab) }),
  },
  collect: {
    routes: { every: '1m', gives: ['route'], run: async (lab) => ({ route: await collectRoutes(lab) }) },
    certificates: {
      every: '1h',
      gives: ['certificate'],
      run: async (lab) => ({ certificate: await collectCertificates(lab) }),
    },
  },
});
