import { type Draft, definePlugin, HostError, HttpError, stat } from '@labstead/sdk';
import { type Any, pageAt, type Row } from '../_media/api.ts';

const WRONG: Record<string, string> = {
  invalid_client: 'The client ID or client secret is wrong',
  invalid_grant: 'The user name or password is wrong',
  unauthorized_client: 'This client may not sign in with a password',
};

async function signIn(lab: Any): Promise<string> {
  const form = {
    grant_type: 'password',
    client_id: String(lab.config.client),
    client_secret: lab.secret('secret'),
    username: String(lab.config.user),
    password: lab.secret('password'),
  };
  const answer = await lab.post<Row>('/oauth/v2/token', undefined, { form }).catch((error: unknown) => {
    const reason =
      error instanceof HttpError && Object.keys(WRONG).find((code) => String(error.text ?? '').includes(code));
    if (reason) throw new HostError('login', WRONG[reason]!);
    throw error;
  });
  if (!answer?.access_token) throw new HostError('answer', 'There is no wallabag at this address');
  return answer.access_token;
}

const readVersion = async (lab: Any) => (await lab.get<Row>('/api/info')).version as string | undefined;

const canFilter = (version = '') => {
  const [major = 0, minor = 0] = version.split('.').map((part) => Number.parseInt(part, 10));
  return major > 2 || (major === 2 && minor >= 7);
};

const countOf = async (lab: Any, filter: Row) =>
  Number((await lab.get<Row>('/api/entries.json', { query: { perPage: 1, detail: 'metadata', ...filter } })).total);

async function collectCounts(lab: Any): Promise<Draft<typeof stat>[]> {
  const version = await readVersion(lab);
  const [unread, archived, broken] = await Promise.all([
    countOf(lab, { archive: 0 }),
    countOf(lab, { archive: 1 }),
    canFilter(version) ? countOf(lab, { notParsed: 1 }) : undefined,
  ]);
  const unit = 'articles';
  return [
    { id: 'unread', name: 'Unread', value: unread, unit, order: 1, link: pageAt(lab, '/unread/list') },
    { id: 'archived', name: 'Archived', value: archived, unit, order: 2, link: pageAt(lab, '/archive/list') },
    ...(broken === undefined
      ? []
      : [{ id: 'broken', name: 'Not loaded', value: broken, unit, order: 3, link: pageAt(lab, '/all/list') }]),
  ];
}

export default definePlugin({
  id: 'wallabag',
  name: 'wallabag',
  what: 'Unread articles',
  about: 'Shows how many saved articles are unread, archived or could not be loaded. Never shows titles.',
  group: 'Other',
  popular: 39,
  logo: 'wallabag',
  provides: { stat },
  finds: {
    images: ['wallabag/wallabag', 'ghcr.io/wallabag/docker', 'ghcr.io/wallabag/wallabag'],
    charts: ['wallabag'],
    port: 80,
    probe: { path: '/api/info', contains: '"appname":"wallabag"' },
  },
  connect: {
    fields: {
      address: { type: 'address', label: 'Address', example: 'http://192.0.2.10:8080' },
      client: { type: 'text', label: 'Client ID' },
      secret: { type: 'secret', label: 'Client secret' },
      user: { type: 'text', label: 'User name' },
      password: { type: 'secret', label: 'Password' },
    },
    guide: {
      get: 'Create API client',
      steps: [
        'Open *API clients management* in the menu of the account',
        'Select *Create a new client*, enter a name and save it',
        'Copy the *Client ID* and the *Client secret*',
        'Enter the user name and password of the same account',
      ],
      access: 'Everything of this account',
      wide: true,
      why: 'The API needs a client and the password, and has nothing that only reads',
      open: { label: 'Open clients', path: '/developer' },
      docs: 'https://doc.wallabag.org/developer/api/oauth/',
    },
    session: async (lab) => ({ headers: { Authorization: `Bearer ${await signIn(lab)}` }, ttl: '50m' }),
    test: async (lab) => {
      const version = await readVersion(lab);
      if (!version) throw new Error('There is no wallabag at this address');
      await countOf(lab, { archive: 0 });
      return { version };
    },
  },
  collect: {
    counts: { every: '30m', gives: ['stat'], run: async (lab) => ({ stat: await collectCounts(lab) }) },
  },
});
