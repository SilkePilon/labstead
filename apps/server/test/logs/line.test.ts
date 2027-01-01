import { describe, expect, it } from 'vitest';
import { isTrouble, markOf, sampleOf, titleOf } from '../../src/logs/group.ts';
import { createReader } from '../../src/logs/line.ts';
import { timeOfText } from '../../src/logs/time.ts';

const read = (text: string) => createReader('UTC')({ text })!;
const NOW = Date.UTC(2026, 11, 31, 12);

describe('log lines', () => {
  it.each([
    ['{"level":50,"time":1798718400000,"msg":"Database locked"}', 'error'],
    ['{"level":"warn","msg":"slow"}', 'warn'],
    ['{"severity":"ERROR","message":"boom"}', 'error'],
    ['time="2026-12-31T10:00:00Z" level=error msg="no such host"', 'error'],
    ['ts=2026-12-31T10:00:00Z caller=main.go:5 level=info msg=started error=null', 'info'],
    ['2026/12/31 10:00:00 [error] 29#29: *1 connect() failed (111: Connection refused)', 'error'],
    ['10.0.0.1 - - [31/Dec/2026:10:00:00 +0000] "GET /x HTTP/1.1" 502 157 "-" "curl"', 'error'],
    ['10.0.0.1 - - [31/Dec/2026:10:00:00 +0000] "GET /error HTTP/1.1" 200 157 "-" "curl"', 'info'],
    ['<3>kernel: Out of memory', 'error'],
    ['<30>systemd[1]: Started', 'info'],
    ['E1231 10:00:00.123456       1 reflector.go:150] Failed to watch', 'error'],
    ['W1231 10:00:00.123456       1 warnings.go:70] deprecated', 'warn'],
    ['2026-12-31 10:00:00.123  WARN 1 --- [main] o.s.b.Application : slow start', 'warn'],
    ['Exception in thread "main" java.lang.NullPointerException', 'error'],
    ['ERROR:root:cannot open file', 'error'],
    ['Traceback (most recent call last):', 'error'],
    ['ValueError: invalid literal', 'error'],
    ['TypeError [ERR_INVALID_ARG_TYPE]: The "path" argument must be of type string', 'error'],
    ['[10:00:00 ERR] Something failed', 'error'],
    ['2026-12-31 10:00:00.1|Error|DownloadService|Could not reach client', 'error'],
    ['[Info] RssSyncService: 0 errors', 'info'],
    ['2026-12-31 10:00:00 UTC [33] FATAL:  password authentication failed', 'error'],
    ['2026-12-31 10:00:00 1 [Warning] Aborted connection', 'warn'],
    ['panic: runtime error: index out of range', 'error'],
    ['\u001b[31mERROR\u001b[0m it broke', 'error'],
    ['Listening on port 8080', 'info'],
    ['The error page was rendered', 'info'],
  ])('%s is %s', (text, level) => {
    expect(read(text).level).toBe(level);
  });

  it('removes colors and control characters', () => {
    expect(read('\u001b[1;32mready\u001b[0m\u0007 in 5 ms\r').text).toBe('ready in 5 ms');
  });

  it.each([
    ['2026-12-31T10:00:00.250Z x', '2026-12-31T10:00:00.250Z'],
    ['2026-12-31T10:00:00+01:00 x', '2026-12-31T09:00:00.000Z'],
    ['[2026-12-31 10:00:00,123] x', '2026-12-31T09:00:00.123Z'],
    ['10.0.0.1 - - [31/Dec/2026:10:00:00 -0500] "GET /"', '2026-12-31T15:00:00.000Z'],
    ['Dec 31 10:00:00 host app[1]: x', '2026-12-31T09:00:00.000Z'],
    ['E1231 10:00:00.5 1 a.go:1] x', '2026-12-31T09:00:00.500Z'],
    ['1:M 31 Dec 2026 10:00:00.123 # Warning', '2026-12-31T09:00:00.123Z'],
  ])('reads the time of %s', (text, time) => {
    expect(new Date(timeOfText(text, 'Europe/Amsterdam', NOW)!).toISOString()).toBe(time);
  });

  it('gives lines of a stack the level of the first line', () => {
    const reader = createReader('UTC');
    reader({ text: 'ERROR request failed', time: 5 });
    expect(reader({ text: '    at handler (/app/index.js:10:5)' })).toMatchObject({ level: 'error', time: 5 });
    expect(reader({ text: 'GET /health' })!.level).toBe('info');
  });
});

describe('equal errors', () => {
  const mark = (text: string) => markOf('app', titleOf(read(text)));
  it.each([
    [
      '2026/12/31 10:00:00 [error] 29#29: *1 connect() to 10.0.0.5:80 failed',
      '2026/12/31 11:30:12 [error] 30#30: *947 connect() to 10.0.0.6:8080 failed',
    ],
    [
      '{"level":50,"time":1,"msg":"User 5 not found","req":"a1"}',
      '{"level":50,"time":2,"msg":"User 77 not found","req":"b2"}',
    ],
    [
      'ERROR job 7f9c2b1e-1111-4222-8333-444455556666 failed after 12.5s',
      'ERROR job 0a0a0a0a-1111-4222-8333-444455556666 failed after 7s',
    ],
    [
      'level=error msg="dial tcp [fd00::1]:443: timeout" attempt=1',
      'level=error msg="dial tcp [fd00::2]:443: timeout" attempt=2',
    ],
  ])('joins %s', (a, b) => {
    expect(mark(a)).toBe(mark(b));
  });
  it('keeps different errors apart and gives a short title', () => {
    expect(mark('ERROR disk full')).not.toBe(mark('ERROR disk missing'));
    expect(titleOf(read('2026/12/31 10:00:00 [error] 29#29: *1 connect() failed'))).toBe('connect() failed');
    expect(titleOf(read('time="2026-12-31T10:00:00Z" level=error msg="Sync failed" err="no such host"'))).toBe(
      'Sync failed: no such host',
    );
    expect(titleOf(read('E1231 10:00:00.123456       1 reflector.go:150] Failed to watch pods'))).toBe(
      'Failed to watch pods',
    );
  });
  it('hides secrets and skips lines without an error', () => {
    expect(sampleOf('ERROR login failed password=hunter2 https://alex:pw@host/x')).toBe(
      'ERROR login failed password=… https://…@host/x',
    );
    expect(isTrouble({ ...read('Finished with 0 errors'), level: 'error' })).toBe(false);
  });
});
