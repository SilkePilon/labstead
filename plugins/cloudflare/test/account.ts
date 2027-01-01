import type { Answers } from '@labstead/kit/test';

const API = 'https://api.cloudflare.com/client/v4';
export const account = '023e105f4ecef8ad9ca31a8372d0c353';
export const zone = '023e105f4ecef8ad9ca31a8372d0c354';
export const remote = 'f70ff985-a4ef-4643-bbbc-4a0ed4fc8415';
export const local = 'c1744f8b-faa1-48a4-9e5c-02ac921467fa';

export const listed = (result: unknown[], page = 1, pages = 1) => ({
  success: true,
  errors: [],
  messages: [],
  result,
  result_info: { page, per_page: 50, count: result.length, total_count: result.length, total_pages: pages },
});
const connection = (place: string) => ({
  client_id: '1bedc50d-42b3-473c-b108-ff3d10c0d925',
  client_version: '2026.12.1',
  colo_name: place,
  id: '1bedc50d-42b3-473c-b108-ff3d10c0d925',
  is_pending_reconnect: false,
  opened_at: '2026-12-31T18:22:34.317854Z',
  origin_ip: '203.0.113.7',
  uuid: '1bedc50d-42b3-473c-b108-ff3d10c0d925',
});
export const tunnels = [
  {
    id: remote,
    account_tag: account,
    name: 'home',
    status: 'healthy',
    config_src: 'cloudflare',
    remote_config: true,
    tun_type: 'cfd_tunnel',
    connections: [connection('ams01'), connection('ams07'), connection('fra03')],
    conns_active_at: '2026-12-31T18:22:34.317854Z',
    conns_inactive_at: null,
    created_at: '2026-10-01T10:00:00.000000Z',
    deleted_at: null,
    metadata: {},
  },
  {
    id: local,
    account_tag: account,
    name: 'nas',
    status: 'down',
    config_src: 'local',
    remote_config: false,
    tun_type: 'cfd_tunnel',
    connections: [],
    conns_active_at: null,
    conns_inactive_at: '2027-01-01T06:00:00.000000Z',
    created_at: '2026-10-01T10:00:00.000000Z',
    deleted_at: null,
    metadata: {},
  },
];
export const pack = (more: object = {}) => ({
  id: '3822ff90-ea29-44df-9e55-21300bb9419b',
  type: 'universal',
  status: 'active',
  certificate_authority: 'lets_encrypt',
  hosts: ['example.com', '*.example.com'],
  primary_certificate: '7e7b8deba8538af625850b7b2530034c',
  validation_method: 'txt',
  validity_days: 90,
  cloudflare_branding: false,
  certificates: [
    {
      id: '7e7b8deba8538af625850b7b2530034c',
      hosts: ['example.com', '*.example.com'],
      issuer: "Let's Encrypt",
      signature: 'ECDSAWithSHA256',
      status: 'active',
      bundle_method: 'ubiquitous',
      zone_id: zone,
      uploaded_on: '2026-12-01T00:00:00Z',
      modified_on: '2026-12-01T00:00:00Z',
      expires_on: '2027-03-01T00:00:00Z',
      priority: 1,
    },
  ],
  ...more,
});
export const numbers = (count: number, more: object = {}) => ({
  data: {
    viewer: {
      zones: [
        {
          zoneTag: zone,
          all: count ? [{ count, sum: { visits: count / 10 } }] : [],
          failed: count ? [{ count: 3 }] : [],
          countries: [
            { sum: { visits: 8 }, dimensions: { clientCountryName: 'NL' } },
            { sum: { visits: 1 }, dimensions: { clientCountryName: 'T1' } },
          ],
          blocked: [{ action: 'block' }, { action: 'block' }],
        },
      ],
    },
  },
  errors: null,
  ...more,
});

export const configuration = {
  success: true,
  errors: [],
  messages: [],
  result: {
    account_id: account,
    tunnel_id: remote,
    version: 4,
    source: 'cloudflare',
    created_at: '2026-10-01T10:00:00Z',
    config: {
      ingress: [
        { hostname: 'photos.example.com', service: 'http://photos:2283', originRequest: {} },
        { hostname: 'admin.example.com', path: 'login', service: 'https://192.0.2.20:8443' },
        { hostname: 'share.example.com', service: 'http://files:80' },
        { hostname: '*.dev.example.com', service: 'http://dev:80' },
        { service: 'http_status:404' },
      ],
    },
  },
};
export const apps = [
  {
    id: 'f174e90a-fafe-4643-bbbc-4a0ed4fc8415',
    name: 'Admin',
    type: 'self_hosted',
    domain: 'admin.example.com',
    destinations: [{ type: 'public', uri: 'admin.example.com' }],
    policies: [{ id: 'a', name: 'Family', decision: 'allow' }],
  },
  {
    id: 'f174e90a-fafe-4643-bbbc-4a0ed4fc8416',
    name: 'Everything for developers',
    type: 'self_hosted',
    domain: '*.dev.example.com',
    self_hosted_domains: ['*.dev.example.com'],
    policies: [{ id: 'b', name: 'Team', decision: 'allow' }],
  },
  {
    id: 'f174e90a-fafe-4643-bbbc-4a0ed4fc8417',
    name: 'Shared files',
    type: 'self_hosted',
    domain: 'share.example.com/',
    policies: [{ id: 'c', name: 'Everybody', decision: 'bypass' }],
  },
  {
    id: 'f174e90a-fafe-4643-bbbc-4a0ed4fc8418',
    name: 'App launcher',
    type: 'app_launcher',
    domain: 'photos.example.com',
  },
];
const record = (name: string, content: string) => ({ id: name, type: 'CNAME', name, content, proxied: true, ttl: 1 });

export const cloud = (more: Answers = {}): Answers => ({
  [`GET ${API}/zones?per_page=50&page=1`]: listed([
    { id: zone, name: 'example.com', status: 'active', paused: false, account: { id: account, name: 'Alex' } },
  ]),
  [`GET ${API}/accounts?per_page=50&page=1`]: listed([{ id: account, name: 'Alex', type: 'standard' }]),
  [`GET ${API}/accounts/${account}/cfd_tunnel?is_deleted=false&per_page=100&page=1`]: listed(tunnels),
  [`GET ${API}/accounts/${account}/cfd_tunnel/${remote}/configurations`]: configuration,
  [`GET ${API}/accounts/${account}/access/apps?per_page=100&page=1`]: listed(apps),
  [`GET ${API}/zones/${zone}/dns_records?type=CNAME&per_page=1000&page=1`]: listed([
    record('files.example.com', `${local}.cfargotunnel.com`),
    record('www.example.com', 'example.com'),
  ]),
  [`GET ${API}/zones/${zone}/ssl/certificate_packs?per_page=50&page=1`]: listed([
    pack(),
    pack({ id: 'b', status: 'expired' }),
  ]),
  [`POST ${API}/graphql`]: numbers(1200),
  ...more,
});
export const at = (path: string) => `${API}${path}`;
