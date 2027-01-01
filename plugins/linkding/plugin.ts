import { type Draft, definePlugin, stat } from '@labstead/sdk';
import { type Any, pageAt, type Row } from '../_media/api.ts';

const countOf = async (lab: Any, path: string, query: Row = {}) => {
  const { count } = await lab.get<{ count: number }>(`/api/bookmarks/${path}`, { query: { limit: 1, ...query } });
  return count;
};

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const [unread, active, archived] = await Promise.all([
    countOf(lab, '', { q: '!unread' }),
    countOf(lab, ''),
    countOf(lab, 'archived/'),
  ]);
  const unit = 'links';
  return [
    { id: 'unread', name: 'Unread', value: unread, unit, order: 1, link: pageAt(lab, '/bookmarks?unread=yes') },
    { id: 'active', name: 'Bookmarks', value: active, unit, order: 2, link: pageAt(lab, '/bookmarks') },
    { id: 'archived', name: 'Archived', value: archived, unit, order: 3, link: pageAt(lab, '/bookmarks/archived') },
  ];
}

export default definePlugin({
  id: 'linkding',
  name: 'linkding',
  what: 'Saved links and links to read',
  about: 'Shows how many links are saved, unread and archived. Never shows titles or addresses of links.',
  group: 'Other',
  popular: 41,
  logo: 'linkding',
  provides: { stat },
  finds: {
    images: ['sissbruecker/linkding', 'ghcr.io/sissbruecker/linkding'],
    charts: ['linkding'],
    port: 9090,
    probe: { path: '/login/', contains: 'Login - Linkding' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:9090' },
      token: { type: 'secret', label: 'API token' },
    },
    headers: { Authorization: 'Token {token}' },
    guide: {
      get: 'Create API token',
      steps: [
        'Open *Settings*, then *Integrations*',
        'Select *Create API token* and enter a name',
        'Copy the token. linkding shows it once',
      ],
      access: 'Everything of this account',
      wide: true,
      why: 'There are no tokens that only read',
      open: { label: 'Open settings', path: '/settings/integrations' },
      docs: 'https://linkding.link/api/',
    },
    test: async (lab) => {
      const profile = await lab.get<Row>('/api/user/profile/');
      if (!profile?.tag_search) throw new Error('There is no linkding at this address');
      return { version: profile.version };
    },
  },
  collect: {
    counts: { every: '10m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
  },
});
