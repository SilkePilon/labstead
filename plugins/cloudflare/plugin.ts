import { certificate, definePlugin, route, site, tunnel } from '@labstead/sdk';
import { fields, test } from './src/api.ts';
import { collectCertificates } from './src/certificates.ts';
import { collectSites } from './src/sites.ts';
import { collectTunnels } from './src/tunnels.ts';

const permissions = ['zone', 'analytics', 'ssl_and_certificates', 'access'].map((key) => ({ key, type: 'read' }));
const create = `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encodeURIComponent(
  JSON.stringify(permissions),
)}&accountId=*&zoneId=all&name=Labstead`;

export default definePlugin({
  id: 'cloudflare',
  name: 'Cloudflare',
  what: 'Tunnels, public addresses and visitors',
  about: 'Shows tunnels with their public addresses, how these are protected, and the requests of every domain.',
  group: 'Network',
  popular: 50,
  logo: 'cloudflare',
  reach: ['api.cloudflare.com'],
  provides: { tunnel, route, site, certificate },
  connect: {
    fields,
    headers: { Authorization: 'Bearer {token}' },
    guide: {
      get: 'Create API token',
      steps: [
        'Open the page below. Four permissions to read are filled in already',
        'Add the account permission *Cloudflare Tunnel Read* to see tunnels',
        'Select *Continue to summary*, then *Create token*',
        'Copy the token. It is only shown once',
      ],
      access: 'Read only',
      open: { label: 'Open API tokens', url: create },
      docs: 'https://developers.cloudflare.com/fundamentals/api/get-started/create-token/',
    },
    test,
  },
  collect: {
    tunnels: { every: '1m', gives: ['tunnel', 'route'], run: async (lab) => ({ ...(await collectTunnels(lab)) }) },
    sites: { every: '15m', gives: ['site'], run: async (lab) => ({ site: await collectSites(lab) }) },
    certificates: {
      every: '6h',
      gives: ['certificate'],
      run: async (lab) => ({ certificate: await collectCertificates(lab) }),
    },
  },
});
