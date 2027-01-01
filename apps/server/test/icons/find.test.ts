import { connect } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Search, searchPage } from '../../src/icons/find.ts';
import { createGet } from '../../src/icons/get.ts';
import { ico, png, svg } from './draw.ts';
import { fails, page, startWeb, to, type Web } from './web.ts';

const HOST = 'photos.example.com';
const oldVite =
  '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" aria-hidden="true" role="img" class="iconify iconify--logos" width="31.88" height="32" preserveAspectRatio="xMidYMid meet" viewBox="0 0 256 257"><defs><linearGradient id="IconifyId1813088fe1fbc01fb466" x1="-.828%" x2="57.636%" y1="7.652%" y2="78.411%"><stop offset="0%" stop-color="#41D1FF"></stop><stop offset="100%" stop-color="#BD34FE"></stop></linearGradient><linearGradient id="IconifyId1813088fe1fbc01fb467" x1="43.376%" x2="50.316%" y1="2.242%" y2="89.03%"><stop offset="0%" stop-color="#FFEA83"></stop><stop offset="8.333%" stop-color="#FFDD35"></stop><stop offset="100%" stop-color="#FFA800"></stop></linearGradient></defs><path fill="url(#IconifyId1813088fe1fbc01fb466)" d="M255.153 37.938L134.897 252.976c-2.483 4.44-8.862 4.466-11.382.048L.875 37.958c-2.746-4.814 1.371-10.646 6.827-9.67l120.385 21.517a6.537 6.537 0 0 0 2.322-.004l117.867-21.483c5.438-.991 9.574 4.796 6.877 9.62Z"></path><path fill="url(#IconifyId1813088fe1fbc01fb467)" d="M185.432.063L96.44 17.501a3.268 3.268 0 0 0-2.634 3.014l-5.474 92.456a3.268 3.268 0 0 0 3.997 3.378l24.777-5.718c2.318-.535 4.413 1.507 3.936 3.838l-7.361 36.047c-.495 2.426 1.782 4.5 4.151 3.78l15.304-4.649c2.372-.72 4.652 1.36 4.15 3.788l-11.698 56.621c-.732 3.542 3.979 5.473 5.943 2.437l1.313-2.028l72.516-144.72c1.215-2.423-.88-5.186-3.54-4.672l-25.505 4.922c-2.396.462-4.435-1.77-3.759-4.114l16.646-57.705c.677-2.35-1.37-4.583-3.769-4.113Z"></path></svg>';

describe('finding the icon of a page', () => {
  let web: Web;
  beforeAll(async () => {
    web = await startWeb();
  });
  afterAll(() => web.close());
  beforeEach(() => {
    for (const host of Object.keys(web.sites)) delete web.sites[host];
    web.asked.length = 0;
  });
  const own = (...hosts: string[]) => {
    const all = new Set([HOST, ...hosts]);
    return (url: URL) => all.has(url.hostname);
  };
  const look = (
    { path = '/', folder = '/', wait = 400, offline = false, ...more }: Partial<Search> & Record<string, unknown> = {},
    at = '127.0.0.1',
  ) =>
    searchPage(
      { url: new URL(web.address(HOST, path as string)), folder: new URL(web.address(HOST, folder as string)) },
      {
        get: createGet({ offline: offline as boolean, wait: wait as number, find: async () => at }),
        own: own(),
        refused: () => false,
        signal: AbortSignal.timeout(5000),
        ...(more as Partial<Search>),
      },
    );
  const show = (head: string, files: Record<string, string | Buffer> = {}) =>
    (web.sites[HOST] = { '/': page(head), ...files });
  const sourceOf = async (...args: Parameters<typeof look>) =>
    (await look(...args))?.icon?.source.replace(web.address(HOST, ''), '') ?? null;

  it.each([
    ['icon', '<link rel="icon" href="/a.png">'],
    ['shortcut icon', "<link rel='shortcut icon' href='/a.png'>"],
    ['no quotes', '<LINK href=/a.png rel=icon>'],
    ['apple-touch-icon', '<link rel="apple-touch-icon" href="a.png">'],
    ['relative', '<link rel="icon" href="./a.png">'],
    ['full address', `<link rel="icon" href="http://${HOST}:PORT/a.png">`],
    ['no scheme', `<link rel="icon" href="//${HOST}:PORT/a.png">`],
    ['signs', '<link rel="icon" href="/a.png?x=1&amp;y=2">'],
    ['after a comment', '<!-- <link rel="icon" href="/old.png"> --><link rel="icon" href="/a.png">'],
    ['after a script', '<script>"<link rel=icon href=/old.png>"</script><link rel="icon" href="/a.png">'],
  ])('reads %s', async (_, head) => {
    show(head.replace('PORT', String(web.port)), {
      '/a.png': png(128),
      '/a.png?x=1&y=2': png(128),
      '/old.png': png(96),
    });
    expect(await sourceOf()).toMatch(/^\/a\.png/);
    expect(web.asked.every((one) => one.startsWith('GET '))).toBe(true);
  });

  it('follows a base tag and the place of the manifest', async () => {
    show('<base href="/static/v2/"><link rel="manifest" href="app.webmanifest">', {
      '/static/v2/app.webmanifest': JSON.stringify({
        name: 'Photo Box',
        icons: [
          { src: 'icons/48.png', sizes: '48x48' },
          { src: 'icons/192.png', sizes: '192x192', purpose: 'any maskable' },
          { src: 'icons/mono.png', sizes: '512x512', purpose: 'monochrome' },
        ],
      }),
      '/static/v2/icons/48.png': png(48),
      '/static/v2/icons/192.png': png(192),
      '/static/v2/icons/mono.png': png(512),
    });
    const seen = await look();
    expect(seen?.icon).toMatchObject({ kind: 'png', width: 192 });
    expect(seen?.names).toContain('Photo Box');
    expect(web.asked).not.toContain(`GET ${HOST}/static/v2/icons/mono.png`);
  });

  it('takes an svg first, then a square picture of a good size, then the largest of an ico', async () => {
    const files = { '/a.svg': svg(), '/wide.png': png(600, 120), '/32.png': png(32), '/180.png': png(180) };
    const links = ['32', '180', 'wide'].map((one) => `<link rel="icon" href="/${one}.png">`).join('');
    show(`${links}<link rel="icon" type="image/svg+xml" href="/a.svg">`, files);
    expect(await sourceOf()).toBe('/a.svg');
    show(links, files);
    expect(await sourceOf()).toBe('/180.png');
    show('<link rel="icon" href="/favicon.ico">', { '/favicon.ico': ico(16, 48, 32) });
    expect((await look())?.icon).toMatchObject({ kind: 'ico', width: 48 });
    show('<link rel="icon" href="/favicon.ico">', { '/favicon.ico': ico(16, png(256), 32) });
    expect((await look())?.icon).toMatchObject({ kind: 'png', width: 256 });
  });

  it('uses an icon inside the page and the usual places', async () => {
    show(`<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(svg())}">`);
    expect(await sourceOf()).toBe('page');
    show('<link rel="icon" href="data:,">', { '/apple-touch-icon.png': png(180) });
    expect(await sourceOf()).toBe('/apple-touch-icon.png');
    show('', { '/favicon.ico': ico(32) });
    expect(await sourceOf()).toBe('/favicon.ico');
  });

  it('uses the picture for sharing only when there is nothing else', async () => {
    const social = '<meta property="og:image" content="/card.png">';
    show(social, { '/card.png': png(300) });
    expect(await sourceOf()).toBe('/card.png');
    show(social, { '/card.png': png(300), '/favicon.ico': ico(16) });
    expect(await sourceOf()).toBe('/favicon.ico');
  });

  it('never takes the icon of another host', async () => {
    web.sites['auth.example.com'] = {
      '/': page('<link rel="icon" href="/sso.png">'),
      '/sso.png': png(192),
      '/login': page('<link rel="icon" href="/sso.png">'),
    };
    const files = { '/favicon.ico': to(web.address('auth.example.com', '/login')) as never };
    web.sites[HOST] = { '/': to(web.address('auth.example.com', '/login')), ...files };
    expect(await look()).toBeNull();
    show(`<meta http-equiv="refresh" content="0; url=${web.address('auth.example.com', '/login')}">`, files);
    expect(await look()).toBeNull();
    show(`<link rel="icon" href="${web.address('auth.example.com', '/sso.png')}">`, files);
    expect((await look())?.icon).toBeNull();
    expect(web.asked.filter((one) => one.includes('auth.example.com'))).toEqual([]);
  });

  it('follows redirects on its own host and stops an endless one', async () => {
    web.sites[HOST] = { '/': to('/web/'), '/web/': page('<link rel="icon" href="a.png">'), '/web/a.png': png(96) };
    expect(await sourceOf()).toBe('/web/a.png');
    web.sites[HOST] = { '*': to('/again') };
    web.asked.length = 0;
    expect(await look()).toBeNull();
    expect(web.asked.length).toBeLessThan(40);
  });

  it('leaves out the icons of frameworks and of the proxy', async () => {
    show('<link rel="icon" type="image/svg+xml" href="/vite.svg">', { '/vite.svg': oldVite });
    expect((await look())?.icon).toBeNull();
    show('<link rel="icon" href="/vite.svg"><link rel="apple-touch-icon" href="/mine.png">', {
      '/vite.svg': oldVite,
      '/mine.png': png(180),
    });
    expect(await sourceOf()).toBe('/mine.png');
    show('<link rel="icon" href="/mine.png">', { '/mine.png': png(180) });
    expect((await look({ refused: () => true }))?.icon).toBeNull();
  });

  it('does not count error pages', async () => {
    const head = page('<link rel="icon" href="/a.png">');
    web.sites[HOST] = { '/': fails(502, head), '/a.png': png(128), '/favicon.ico': ico(32) };
    expect(await look()).toBeNull();
    web.sites[HOST] = { '/': fails(404, head), '/a.png': png(128) };
    expect(await look()).toBeNull();
    web.sites[HOST] = { '/': fails(401, ''), '/favicon.ico': ico(32) };
    expect(await sourceOf()).toBe('/favicon.ico');
  });

  it('takes scripts out of an svg and refuses what stays unsafe', async () => {
    const link = '<link rel="icon" href="/a.svg">';
    show(link, { '/a.svg': svg('<script>alert(1)</script><circle r="5" onload="alert(2)" fill="#28d"/>') });
    const text = (await look())?.icon?.bytes.toString() ?? '';
    expect(text).toContain('<circle');
    expect(text).not.toMatch(/script|onload|alert/);
    show(link, { '/a.svg': svg('<script>alert(1)') });
    expect((await look())?.icon).toBeNull();
    show(link, { '/a.svg': svg('<a href="javascript:alert(1)"><circle r="5"/></a>') });
    expect((await look())?.icon).toBeNull();
  });

  it('shows the dark style of an svg that has one', async () => {
    const style =
      '<style>path{fill:#000}@media (prefers-color-scheme: dark){path{fill:#fff}}</style><path d="M0 0h9"/>';
    show('<link rel="icon" href="/a.svg">', { '/a.svg': svg(style) });
    expect((await look())?.icon?.bytes.toString()).toContain('@media (min-width:0){path{fill:#fff}}');
  });

  it('goes by the bytes and not by the name', async () => {
    show('<link rel="icon" href="/a.png"><link rel="icon" href="/b.ico">', {
      '/a.png': page('not a picture'),
      '/b.ico': png(64),
    });
    expect((await look())?.icon).toMatchObject({ kind: 'png', width: 64 });
    show('<link rel="icon" href="/a.svg">', { '/a.svg': page('', svg()) });
    expect((await look())?.icon).toBeNull();
  });

  it('leaves large and slow files', async () => {
    const large = Buffer.concat([png(128), Buffer.alloc(300 * 1024)]);
    const links =
      '<link rel="icon" sizes="192x192" href="/large.png"><link rel="icon" sizes="64x64" href="/small.png">';
    show(links, { '/large.png': large, '/small.png': png(64) });
    expect(await sourceOf()).toBe('/small.png');
    show(links, { '/large.png': (() => {}) as never, '/small.png': png(64) });
    expect(await sourceOf({ wait: 150 })).toBe('/small.png');
    web.sites[HOST] = { '/': page('<link rel="icon" href="/a.png">', 'x'.repeat(3_000_000)), '/a.png': png(128) };
    expect(await sourceOf()).toBe('/a.png');
  });

  it('reads a broken page quickly', async () => {
    web.sites[HOST] = { '/': `<html><link ${'a'.repeat(400_000)}`, '/favicon.ico': ico(32) };
    const from = performance.now();
    expect(await sourceOf()).toBe('/favicon.ico');
    web.sites[HOST] = { '/': `<html>${'<link "'.repeat(70_000)}` };
    await look();
    show('<link rel="icon" href="/a.svg">', { '/a.svg': svg('<script>'.repeat(30_000)) });
    await look();
    expect(performance.now() - from).toBeLessThan(1500);
  });

  it('only visits private addresses when it is offline', async () => {
    show('<link rel="icon" href="/a.png">', { '/a.png': png(128) });
    expect(await sourceOf({ offline: true })).toBe('/a.png');
    expect(await look({ offline: true, wait: 100 }, '192.0.2.10')).toBeNull();
    expect(await look({ wait: 100 }, '169.254.169.254')).toBeNull();
  });

  it('stays in the folder of an app that shares its host', async () => {
    web.sites[HOST] = { '/photos/': page(''), '/favicon.ico': ico(48), '/photos/favicon.ico': ico(32) };
    expect(await sourceOf({ path: '/photos/', folder: '/photos/' })).toBe('/photos/favicon.ico');
  });

  it('goes into a cluster the way the server gives', async () => {
    const inside = 'photos.media.svc';
    web.sites[inside] = { '/': page('<link rel="icon" href="/a.png">'), '/a.png': png(128) };
    const opened: string[] = [];
    const url = new URL(`http://${inside}:8080/`);
    const seen = await searchPage(
      { url, folder: url },
      {
        get: createGet({ offline: true, wait: 400, find: async () => Promise.reject(new Error('no such name')) }),
        own: ({ hostname }) => hostname === inside,
        refused: () => false,
        signal: AbortSignal.timeout(2000),
        tunnel: {
          host: inside,
          open: async ({ host, port }) => {
            opened.push(`${host}:${port}`);
            return connect(web.port, '127.0.0.1');
          },
        },
      },
    );
    expect(seen?.icon?.width).toBe(128);
    expect(new Set(opened)).toEqual(new Set([`${inside}:8080`]));
  });
});
