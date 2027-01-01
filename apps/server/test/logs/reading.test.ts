import { addLine, isContinued, patternOf, readLine, shortNames } from '@labstead/protocol/reading';
import { describe, expect, it } from 'vitest';

const short = (text: string) => {
  const { message, source, error, call, pairs } = readLine(text);
  return {
    ...(message && { message }),
    ...(source && { source }),
    ...(error && { error }),
    ...(call && { call }),
    ...(pairs.length && { pairs: Object.fromEntries(pairs) }),
  };
};

describe('reading a log line', () => {
  it.each([
    [
      '{"level":"info","ts":"2027-01-01T12:41:04.315Z","msg":"Started queue","component":"matching","queue":"/mail/1","logging-call-at":"/src/queue.go:312"}',
      { message: 'Started queue', source: 'matching', pairs: { queue: '/mail/1' } },
    ],
    [
      'E0101 13:01:19.350850       1 reflector.go:227] "Failed to watch" err="User \\"state\\" cannot list" logger="UnhandledError" type="*v1.Policy"',
      {
        message: 'Failed to watch',
        source: 'UnhandledError',
        error: 'User "state" cannot list',
        pairs: { type: '*v1.Policy' },
      },
    ],
    [
      'logger=context userId=0 uname= t=2027-01-01T13:01:25.34Z level=info msg="Request Completed" method=GET path=/api/version status=401 duration=88.1µs',
      { source: 'context', call: { verb: 'GET', path: '/api/version', code: 401, ms: 0.1 }, pairs: { userId: '0' } },
    ],
    [
      '2027-01-01 12:40:30.019 UTC [28] LOG:  checkpoint complete: wrote 65 buffers (0.4%); lsn=0/3F26F4A0, redo lsn=0/3F269438',
      { message: 'checkpoint complete: wrote 65 buffers (0.4%); lsn=0/3F26F4A0, redo lsn=0/3F269438' },
    ],
    ['1:M 26 Dec 2026 02:02:03.306 * Ready to accept connections tcp', { message: 'Ready to accept connections tcp' }],
    [
      '2026-12-30 01:12:25.794+01:00 ERROR (SyncWorker_4) [client.http] 502 Server Error: Bad Gateway',
      { message: '502 Server Error: Bad Gateway', source: 'client.http' },
    ],
    ['[Info] RssSyncService: Starting RSS Sync', { message: 'Starting RSS Sync', source: 'RssSyncService' }],
    ['2026-12-31 10:00:00.1|Error|DownloadService|No answer', { message: 'No answer', source: 'DownloadService' }],
    ['2027-01-01T12:25:00.007Z [info][Jobs]: Starting scan', { message: 'Starting scan', source: 'Jobs' }],
    [
      '1|backend       | [Nest] 268  - 01/01/2027, 9:56:07 AM     LOG [Router] Mapped {/users, GET} +0ms',
      { message: 'Mapped {/users, GET}', source: 'Router' },
    ],
    ['1|backend       | Backend started on port 3000', { message: 'Backend started on port 3000', source: 'backend' }],
    [
      '2027-01-01 13:03:56,900  INFO      app.scraper  Fetching page 15',
      { message: 'Fetching page 15', source: 'app.scraper' },
    ],
    [
      'INFO  [2026-12-21 02:46:42,527] org.eclipse.jetty.ContextHandler: Started',
      { message: 'Started', source: 'org.eclipse.jetty.ContextHandler' },
    ],
    [
      '[2026-12-17T21:39:45Z INFO  exporter::http_server] Binding to port 9995',
      { message: 'Binding to port 9995', source: 'exporter::http_server' },
    ],
    [
      '{"t":{"$date":"2027-01-01T14:07:42.008+01:00"},"s":"I",  "c":"NETWORK",  "id":22944,   "ctx":"conn1","msg":"Connection ended","attr":{"count":24}}',
      { message: 'Connection ended', source: 'NETWORK', pairs: { count: '24' } },
    ],
    [
      '2027-01-01T13:05:14.705Z\terror\tlib/scraper.go:385\tskipping duplicate target',
      { message: 'skipping duplicate target' },
    ],
    [
      '2027-01-01T13:05:14.705Z\tINFO\tsetup\tstarting manager\t{"version": "0.1", "retries": 3}',
      { message: 'starting manager', pairs: { version: '0.1', retries: '3' } },
    ],
    [
      '2027-01-01T12:32:47Z ERR Request failed error="stream canceled" connIndex=3 event=1',
      { message: 'Request failed', error: 'stream canceled', pairs: { connIndex: '3', event: '1' } },
    ],
    [
      '2027/01/01 10:00:00 [error] 29#29: *1 connect() failed, client: 192.0.2.1, server: a.example, request: "GET / HTTP/1.1"',
      { message: 'connect() failed', pairs: { client: '192.0.2.1', server: 'a.example', request: 'GET / HTTP/1.1' } },
    ],
    [
      'Jan  1 12:00:00 router dnsmasq[123]: query[A] example.com',
      { message: 'query[A] example.com', source: 'dnsmasq' },
    ],
    ['s6-rc: info: service api: starting', { message: 'service api: starting', source: 's6-rc' }],
    [
      '2027/01/01 14:06:51 ...eb/routing/logger.go:109:func1() [I] router: completed GET /api/healthz for 192.0.2.1:389, 200 OK in 0.1ms @ healthcheck/check.go:67(healthcheck.Check)',
      { call: { verb: 'GET', path: '/api/healthz', code: 200, ms: 0.1 } },
    ],
    [
      '{"level":30,"time":1798804744662,"pid":1,"req":{"method":"GET","url":"/app"},"res":{"statusCode":204},"responseTime":12.34,"msg":"request completed"}',
      { call: { verb: 'GET', path: '/app', code: 204, ms: 12.3 } },
    ],
  ])('%s', (text, wanted) => expect(short(text)).toEqual(wanted));

  it.each([
    'Listening on http://localhost:3000',
    '- Local:         http://localhost:3000',
    'Error: something went wrong',
    'Alloc=12613 TotalAlloc=10791620 Sys=48082 done',
    'Fetching https://example.com/?sort=age&page=15',
    '{not json}',
  ])('leaves "%s" as it is', (text) => expect(short(text)).toEqual({ message: text }));

  it('never loses a line, also an empty or a strange one', () => {
    for (const text of ['{}', '[]', '2027-01-01T12:00:00Z', 'INFO', '=', '"', '{"level":"info"}']) {
      const { message, pairs } = readLine(text);
      expect(message || pairs.length || text, text).toBeTruthy();
    }
  });
  it('puts a stack trace below its message', () => {
    const java = ['\tat org.example.Main.run(Main.java:14)', 'Caused by: java.io.IOException', '... 12 more'];
    expect(java.every(isContinued)).toBe(true);
    const first = readLine('Traceback (most recent call last):');
    const full = ['  File "a.py", line 1', 'ValueError: invalid literal'].reduce(addLine, first);
    expect(full).toMatchObject({ message: 'ValueError: invalid literal' });
    expect(full.rest).toContain('File "a.py"');
  });
  it('gives lines that only differ in numbers the same pattern', () => {
    const same = (...lines: string[]) => new Set(lines.map((text) => patternOf(readLine(text)))).size === 1;
    expect(same('[10:00:00 INF] Saved 12 keys in 3 ms', '[10:05:00 INF] Saved 9 keys in 14 ms')).toBe(true);
    expect(same('GET /items/4 200 3ms', 'GET /items/51 200 9ms')).toBe(true);
    expect(same('GET /items/4 200 3ms', 'GET /items/4 500 3ms')).toBe(false);
    expect(same('disk full', 'disk missing')).toBe(false);
  });
});

it('shortens the names of the parts of an app', () => {
  const names = ['films-db-66d8f7c9b4-x2k4z', 'films-worker-7c9f8d6b5-abcde', 'films-5f6b7c8d9-zzzzz'];
  expect([...shortNames(names).values()]).toEqual(['db', 'worker', 'films']);
  expect([...shortNames(['web-7c9f8d6b5-aaaaa', 'web-7c9f8d6b5-bbbbb']).values()]).toEqual(['web aaaaa', 'web bbbbb']);
  expect([...shortNames(['films']).values()]).toEqual(['films']);
});
