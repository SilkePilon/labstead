import { get } from 'node:http';
import { addresses } from '../network.ts';

const hosts = [
  'home.example',
  'media.home.example',
  'requests.home.example',
  'vault.home.example',
  'photos.home.example',
];

export function startVisits(): void {
  setInterval(() => {
    const host = hosts[Math.floor(Math.random() * hosts.length)];
    get({ host: addresses.docker, port: 80, path: '/', headers: { host }, timeout: 5000 }, (response) =>
      response.resume(),
    ).on('error', () => {});
  }, 4000);
}
