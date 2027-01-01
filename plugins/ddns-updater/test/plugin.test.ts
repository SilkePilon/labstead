import { type Answers, openPlugin, reply } from '@labstead/kit/test';
import { expect, test } from 'vitest';

const folder = new URL('..', import.meta.url);
const fields = { address: 'http://192.0.2.10:8000' };
const TOKEN = '11111111-2222-3333-4444-555555555555';
const failure = `Get &#34;https://www.duckdns.org/update?domains=home.example.org&amp;token=${TOKEN}&amp;verbose=true&#34;: dial tcp: lookup www.duckdns.org on 127.0.0.11:53: no such host`;
const row = (name: string, status: string, ip = 'N/A', before = 'N/A', version = 'ipv4') => `
      <tr>
        <td data-label="Domain"><a href="http://${name}">${name}</a></td>
        <td data-label="Owner">@</td>
        <td data-label="Provider"><a href="https://www.duckdns.org/">DuckDNS</a></td>
        <td data-label="IP Version">${version}</td>
        <td data-label="Update Status">${status}</td>
        <td data-label="Current IP">${ip === 'N/A' ? ip : `<a href="https://ipinfo.io/${ip}">${ip}</a>`}</td>
        <td data-label="Previous IPs">${before}</td>
      </tr>`;
const page = (...rows: string[]) =>
  `<html><head><title>DDNS Updater</title></head><body><table><thead><tr><th>Domain</th></tr></thead><tbody>${rows.join('')}</tbody></table></body></html>`;
const span = (kind: string, word: string, more: string) => `<span class="${kind}">${word}</span> ${more}`;
const open = (answers: Answers) => openPlugin(folder, { answers, fields });

test('reads every record', async () => {
  await using plugin = await open({
    'GET /': page(
      row(
        'home.example.org',
        span('uptodate', 'Up to date', '(no IP change for 3h), 1m30s ago'),
        '203.0.113.7',
        '203.0.113.5, 203.0.113.6, and 4 more',
      ),
      row('photos.example.org', span('success', 'Success', '(changed to 203.0.113.7), 20s ago'), '203.0.113.7'),
      row('wiki.example.org', span('error', 'Failure', `(${failure}), 5s ago`), 'N/A', 'N/A', 'ipv4 or ipv6'),
      row('shop.example.org', span('error', 'Public IP unknown', ', 0s ago')),
      row('new.example.org', 'N/A'),
      row('busy.example.org', span('updating', 'Updating', ', 0s ago')),
    ),
  });
  expect(await plugin.test()).toEqual({ name: 'DDNS Updater', about: '6 records' });
  const { dnsRecord } = await plugin.collect();
  expect(dnsRecord).toMatchObject([
    {
      state: 'synced',
      address: '203.0.113.7',
      provider: 'DuckDNS',
      version: 'IPv4',
      before: ['203.0.113.5', '203.0.113.6'],
    },
    { state: 'synced', address: '203.0.113.7' },
    { state: 'failed', version: 'IPv4 and IPv6', problem: 'The name is not known' },
    { state: 'failed', problem: 'The public address of the home is not known' },
    { state: 'unknown' },
    { state: 'syncing' },
  ]);
  expect((dnsRecord![0].checkedAt - dnsRecord![0].changedAt) / 60_000).toBeCloseTo(178.5, 1);
  expect(dnsRecord![1].changedAt).toBe(dnsRecord![1].checkedAt);
});

test('never shows a token of a provider', async () => {
  const message = failure.replace('no such host', `refused with token=${TOKEN}`);
  await using plugin = await open({
    'GET /': page(row('home.example.org', span('error', 'Failure', `(${message}), 5s ago`))),
    'GET /update': reply(500, {
      errors: [`Get "https://www.duckdns.org/update?token=${TOKEN}&verbose=true": unexpected status 400`],
    }),
  });
  const { dnsRecord } = await plugin.collect();
  expect(dnsRecord![0].problem).toContain('www.duckdns.org');
  expect(JSON.stringify(dnsRecord)).not.toContain(TOKEN);
  const failed = await plugin.act('update', 'home.example.org ipv4').catch((error: Error) => error.message);
  expect(failed).toBe('www.duckdns.org: unexpected status 400');
});

test('keeps the time of the last change still while its text gets older', async () => {
  const at = (still: string) =>
    page(row('home.example.org', span('uptodate', 'Up to date', `(no IP change for ${still}), 1m ago`), '203.0.113.7'));
  await using plugin = await open({ 'GET /': at('3h') });
  const first = (await plugin.collect()).dnsRecord![0].changedAt;
  plugin.answer('GET /', at('4h'));
  expect((await plugin.collect()).dnsRecord![0].changedAt).toBe(first);
  plugin.answer('GET /', at('5m'));
  expect((await plugin.collect()).dnsRecord![0].changedAt).toBeGreaterThan(first);
});

test('updates, and works without records', async () => {
  await using plugin = await open({ 'GET /': page(row('a.example.org', 'N/A')), 'GET /update': 'All records updated' });
  await plugin.collect();
  await plugin.act('update', 'a.example.org ipv4');
  expect(plugin.sent.some(({ path }) => path === '/update')).toBe(true);
  await using empty = await open({ 'GET /': page() });
  expect((await empty.collect()).dnsRecord).toEqual([]);
});

test('says what is wrong', async () => {
  await using plugin = await open({});
  plugin.break(reply(200, '<html><title>Other</title></html>'));
  await expect(plugin.test()).rejects.toThrow('There is no DDNS Updater');
  plugin.break('refused');
  await expect(plugin.test()).rejects.toMatchObject({ code: 'refused' });
});
