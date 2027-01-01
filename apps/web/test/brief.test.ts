import { expect, it } from 'vitest';
import { briefError, briefTitle } from '../src/lib/brief';

it('shortens host names in the titles on cards', () => {
  expect(briefTitle('seerr.example.com is public', 'seerr.example.com', 'Seerr')).toBe('Seerr is public');
  expect(briefTitle('Certificate printer.home.example', 'printer.home.example', undefined)).toBe('Certificate printer');
  expect(briefTitle('Certificate *.home.example', '*.home.example', undefined)).toBe('Certificate home');
  expect(briefTitle('Volume Photos', 'Photos', 'Immich')).toBe('Volume Photos');
  expect(briefTitle('Cloudflare Tunnel is down', 'Cloudflare Tunnel', undefined)).toBe('Cloudflare Tunnel');
  expect(briefTitle('Immich restarts', undefined, undefined)).toBe('Immich restarts');
});
it('keeps the message of a log line', () => {
  expect(briefError('[app::limit][ERROR] Too many admin requests')).toBe('Too many admin requests');
  expect(briefError('FileReader: Unable to parse media info from file: /media/a/b.mkv')).toBe(
    'Unable to parse media info from file',
  );
  expect(briefError('connection refused')).toBe('Connection refused');
});
