import { expect, test } from 'vitest';
import { findService, logoOf, properName, serviceNamed } from '../services.ts';

test('a name that means a known app is written as its makers do', () => {
  expect(properName('Qbittorrent', findService('lscr.io/linuxserver/qbittorrent:5.1'))).toBe('qBittorrent');
  expect(properName('Pihole', serviceNamed('Pihole'))).toBe('Pi-hole');
});
test('an own name stays', () => {
  expect(properName('Films of Alex', findService('jellyfin/jellyfin:12'))).toBe('Films of Alex');
});
test('the logo comes from the image, then from the name', () => {
  expect(logoOf('ghcr.io/home-operations/radarr:6', 'Movies')).toBe('radarr');
  expect(logoOf('registry.home.example/own/build:1', 'Home Assistant')).toBe('home-assistant');
  expect(logoOf('registry.home.example/own/build:1', 'Metallb')).toBe('metallb');
  expect(logoOf('registry.home.example/own/app:1', 'App')).toBeUndefined();
});
