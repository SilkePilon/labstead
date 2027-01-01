import { describe, expect, it } from 'vitest';
import { linesOf } from '../../src/git/lines.ts';
import { summarize } from '../../src/git/summary.ts';

const manifest = `apiVersion: apps/v1
kind: Deployment
metadata:
  name: memos
spec:
  replicas: 1
  template:
    spec:
      containers:
        - name: memos
          image: neosmemo/memos:26.11.2@sha256:aaaaaaaaaaaaaaaa
          env:
            - name: TZ
              value: Europe/Amsterdam
            - name: MODE
              value: prod
          resources:
            requests:
              cpu: 10m
              memory: 16Mi
            limits:
              memory: 128Mi
          livenessProbe:
            failureThreshold: 3
`;
const compose = `services:
  web:
    image: ghcr.io/alex/web:latest
    restart: unless-stopped
    mem_limit: 512m
    environment:
      TZ: Europe/Amsterdam
      - LOG_LEVEL=info
    cpus: "1.5"
`;
const change = (text: string, ...swaps: [string, string][]) => {
  const after = swaps.reduce((all, [from, to]) => all.replace(from, to), text);
  return summarize([{ path: 'a.yaml', created: false, removed: false, lines: linesOf(text, after) }], 'Memos', 'Chore');
};

describe('summarize', () => {
  it('names a new version', () => {
    expect(change(manifest, ['26.11.2@sha256:aaaaaaaaaaaaaaaa', '26.12.0@sha256:bbbb'])).toMatchObject({
      type: 'update',
      icon: 'update',
      what: 'memos',
      from: '26.11.2',
      to: '26.12.0',
    });
  });
  it('shows digests when only the digest changed', () => {
    expect(change(manifest, ['sha256:aaaaaaaaaaaaaaaa', 'sha256:bbbbbbbbbbbb'])).toMatchObject({
      from: 'aaaaaaa',
      to: 'bbbbbbb',
    });
  });
  it('tells limits and reservations apart', () => {
    expect(change(manifest, ['memory: 128Mi', 'memory: 1Gi'])).toMatchObject({
      what: 'Memory',
      from: '128 MiB',
      to: '1 GiB',
    });
    expect(change(manifest, ['memory: 16Mi', 'memory: 64Mi'])).toMatchObject({ what: 'Reserved memory', to: '64 MiB' });
    expect(change(compose, ['mem_limit: 512m', 'mem_limit: 1g'])).toMatchObject({ from: '512 MiB', to: '1 GiB' });
    expect(change(compose, ['cpus: "1.5"', 'cpus: "1"'])).toMatchObject({
      what: 'CPU',
      from: '1.5 cores',
      to: '1 core',
    });
  });
  it('names variables without their value', () => {
    expect(change(manifest, ['value: prod', 'value: secret-demo'])).toEqual({
      type: 'settings',
      icon: 'code',
      what: 'MODE',
      from: undefined,
      to: 'Edited',
    });
    expect(change(manifest, ['            - name: MODE\n              value: prod\n', ''])).toMatchObject({
      what: 'MODE',
      to: 'Removed',
    });
    expect(change(compose, ['LOG_LEVEL=info', 'LOG_LEVEL=debug'])).toMatchObject({ what: 'LOG_LEVEL', to: 'Edited' });
    expect(change(compose, ['TZ: Europe/Amsterdam', 'TZ: UTC'])).toMatchObject({ what: 'TZ' });
  });
  it('joins several settings', () => {
    const many = change(
      manifest,
      ['memory: 128Mi', 'memory: 1Gi'],
      ['replicas: 1', 'replicas: 2'],
      ['failureThreshold: 3', 'failureThreshold: 6'],
    );
    expect(many).toMatchObject({ icon: 'sliders', what: 'Settings', to: 'Replicas, Memory, Health check' });
  });
  it('falls back to the title of the commit', () => {
    expect(change(compose, ['services:', 'name: x\nservices:'])).toMatchObject({ type: 'other', to: 'Chore' });
  });
  it('knows new and removed apps', () => {
    const file = { path: 'a', lines: linesOf('', manifest) };
    expect(summarize([{ ...file, created: true, removed: false }], 'Memos')).toMatchObject({
      type: 'install',
      to: 'Memos',
    });
    expect(summarize([{ ...file, created: false, removed: true }], 'Memos')).toMatchObject({
      type: 'remove',
      from: 'Memos',
    });
  });
  it('sees a new chart version', () => {
    const chart = 'spec:\n  source:\n    chart: podinfo\n    targetRevision: 6.16.0\n';
    expect(change(chart, ['6.16.0', '6.17.0'])).toMatchObject({
      what: 'Chart',
      from: '6.16.0',
      to: '6.17.0',
      type: 'update',
    });
  });
});
