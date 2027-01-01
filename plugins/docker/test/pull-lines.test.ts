import { expect, test } from 'vitest';
import { PullLines } from '../src/host/images.ts';

test('shows one line for a layer, when it is there', () => {
  const told = new PullLines();
  const events = [
    { status: 'Pulling from library/web', id: '1.2' },
    { status: 'Already exists', id: 'aaa' },
    { status: 'Pulling fs layer', id: 'bbb' },
    { status: 'Downloading', id: 'bbb', progressDetail: { current: 1e6, total: 12.4e6 } },
    { status: 'Downloading', id: 'bbb', progressDetail: { current: 9e6, total: 12.4e6 } },
    { status: 'Verifying Checksum', id: 'bbb' },
    { status: 'Download complete', id: 'bbb' },
    { status: 'Extracting', id: 'bbb', progressDetail: { current: 1, total: 12.4e6 } },
    { status: 'Pull complete', id: 'bbb' },
    { status: 'Digest: sha256:0f' },
    { status: 'Status: Downloaded newer image for web:1.2' },
  ];
  expect(events.flatMap((event) => told.read(event) ?? [])).toEqual([
    '1.2: Pulling from library/web',
    'aaa: Already exists',
    'bbb: Pull complete (12.4 MB)',
    'Digest: sha256:0f',
    'Status: Downloaded newer image for web:1.2',
  ]);
  expect(told.rest()).toEqual([]);
});

test('shows layers of an engine that only says that the download is complete', () => {
  const told = new PullLines();
  told.read({ status: 'Downloading', id: 'bbb', progressDetail: { total: 2000 } });
  expect(told.read({ status: 'Download complete', id: 'bbb' })).toBeUndefined();
  expect(told.rest()).toEqual(['bbb: Download complete (2 kB)']);
});
