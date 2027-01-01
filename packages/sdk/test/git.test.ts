import { describe, expect, it } from 'vitest';
import { isSameServer, publicRepo, repoAddress, sameRepo } from '../src/git.ts';

describe('Addresses of repositories', () => {
  it('reads every form', () => {
    const cases: [string, object][] = [
      ['https://git.example.com/alex/home.git', { host: 'git.example.com', scheme: 'https', path: 'alex/home' }],
      ['https://alex:token@Git.Example.com:8443/alex/home/', { host: 'git.example.com', port: '8443', user: 'alex' }],
      ['git@git.example.com:group/sub/home.git', { scheme: 'ssh', user: 'git', path: 'group/sub/home' }],
      ['ssh://git@git.example.com:2222/alex/home.git', { scheme: 'ssh', port: '2222', path: 'alex/home' }],
      ['git.example.com:alex/home', { scheme: 'ssh', host: 'git.example.com', path: 'alex/home' }],
      ['git@[2001:db8::1]:alex/home', { scheme: 'ssh', host: '[2001:db8::1]' }],
      ['git+ssh://git@git.example.com/alex/home', { scheme: 'ssh', path: 'alex/home' }],
      ['git://git.example.com/home.git', { scheme: 'git', path: 'home', web: false }],
      ['https://git.example.com/git/alex/home.git?ref=main', { path: 'git/alex/home', web: true }],
      ['git@ssh.dev.azure.com:v3/alex/Home%20Lab/apps', { host: 'ssh.dev.azure.com', path: 'v3/alex/Home%20Lab/apps' }],
      ['oci://registry.example.com/charts/app', { scheme: 'other' }],
    ];
    for (const [text, wanted] of cases) expect(repoAddress(text), text).toMatchObject(wanted);
    for (const text of ['', 'alex/home', '/srv/git/home.git', 'https://git.example.com/'])
      expect(repoAddress(text), text).toBeUndefined();
  });
  it('compares them without case, spaces and endings', () => {
    expect(sameRepo('git@git.example.com:alex/home.git', 'https://git.example.com/Alex/home')).toBe(true);
    expect(sameRepo('https://git.example.com/a/Home%20Lab', 'https://git.example.com/a/home lab')).toBe(true);
    expect(sameRepo('https://git.example.com/alex/home', 'https://git.example.com/alex/other')).toBe(false);
  });
  it('tells servers on one machine apart by their port', () => {
    const same = (a: string, b: string) => isSameServer(repoAddress(a)!, repoAddress(b)!);
    expect(same('http://192.0.2.11:3000/a/b', 'http://192.0.2.11:3001/a/b')).toBe(false);
    expect(same('https://git.example.com/a/b', 'https://git.example.com:443/c')).toBe(true);
    expect(same('ssh://git@192.0.2.11:2222/a/b', 'http://192.0.2.11:3000/a/b')).toBe(true);
  });
  it('leaves out passwords', () => {
    expect(publicRepo('https://alex:token@git.example.com:8443/alex/home.git')).toBe(
      'https://git.example.com:8443/alex/home',
    );
    expect(publicRepo('git@git.example.com:alex/home.git')).toBe('ssh://git@git.example.com/alex/home');
    expect(publicRepo('oci://registry.example.com/charts/app')).toBeUndefined();
  });
});
