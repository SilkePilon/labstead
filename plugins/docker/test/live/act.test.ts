import type { RunChunk } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { bb, hostName, inspect, onHost } from './host.ts';
import { openLive } from './stage.ts';

const image = `${bb}:1.38`;
const run = (name: string, rest: string) => `docker run -d --name labstead-act-${name} --stop-signal KILL ${rest}`;

describe.skipIf(!process.env.DOCKER_LAB)('acting on containers and the machine', () => {
  let stage: Awaited<ReturnType<typeof openLive>>;
  const id = (name: string) => `labstead-act-${name}`;
  const act = async (action: string, kind: string, target: string, input = {}) => {
    const notes = await stage.call(['actions', action, 'run'], [{ item: stage.one(kind, target), input }], {
      timeoutMs: 60_000,
    });
    return notes;
  };
  beforeAll(async () => {
    await onHost(`docker rm -fv $(docker ps -aq --filter name=labstead-act) 2>/dev/null; docker network create labstead-act-net
${run('vpn', `${image} sleep 100000`)}; ${run('rider', `--network container:labstead-act-vpn ${image} sleep 100000`)}
${run('one', `-p 39185:80 ${image} sleep 100000`)}; docker create --name labstead-act-two -p 39185:80 ${image} sleep 1
${run('crash', `--restart always ${hostName.includes('podman') ? '--log-driver k8s-file' : ''} ${image} sh -c 'echo bad setting; exit 9'`)}
${run('job', `--label ofelia.job-exec.tidy.schedule=@daily --label 'ofelia.job-exec.tidy.command=echo gone wrong; exit 2' -v labstead-act-data:/data ${image} sleep 100000`)}; docker volume create labstead-act-free`);
    stage = await openLive();
    await Promise.all(['containers', 'volumes', 'jobs'].map((name) => stage.collect(name)));
  }, 60_000);
  afterAll(async () => {
    await onHost(
      'docker rm -fv $(docker ps -aq --filter name=labstead-act); docker volume rm labstead-act-data labstead-act-free; docker network rm labstead-act-net; true',
    );
    await stage?.close();
  }, 30_000);

  test('a restart brings along what uses the network', async () => {
    const before = await inspect(id('rider'));
    await act('restart', 'part', id('vpn'));
    const after = await inspect(id('rider'));
    expect(after.Id).toBe(before.Id);
    expect(after.State.Running).toBe(true);
    expect(after.State.StartedAt).not.toBe(before.State.StartedAt);
  }, 60_000);

  test('problems are said in words', async () => {
    if (!hostName.includes('podman'))
      await expect(act('start', 'part', id('two'))).rejects.toThrow('port 39185 is already used by labstead-act-one');
    await expect(act('restart', 'part', id('crash'))).rejects.toThrow(
      /does not stay running.*exit code 9.*bad setting/,
    );
    await expect(act('remove', 'part', id('vpn'))).rejects.toThrow(
      'labstead-act-rider uses the network of labstead-act-vpn',
    );
    await expect(act('remove', 'volume', 'labstead-act-data')).rejects.toThrow('labstead-act-job uses this volume');
    await expect(act('run', 'job', 'labstead-act-job/job-exec.tidy')).rejects.toThrow('Tidy failed: gone wrong');
  }, 60_000);

  test('a network is joined, a free volume and a container are removed', async () => {
    await act('joinNetwork', 'part', id('one'), { network: 'labstead-act-net' });
    expect(Object.keys((await inspect(id('one'))).NetworkSettings.Networks)).toContain('labstead-act-net');
    await Promise.all([act('remove', 'volume', 'labstead-act-free'), act('remove', 'part', id('two'))]);
    expect(
      await onHost('docker volume ls -q | grep act-free; docker ps -aq --filter name=labstead-act-two; true'),
    ).toBe('');
  }, 60_000);

  test('a command on the machine ends when nobody listens', async () => {
    const stop = new AbortController();
    const mark = `labstead-loop-${Date.now()}`;
    const stream = (await stage.call(
      ['runner', 'run'],
      [
        {
          item: stage.one('machine', 'host'),
          command: 'sh',
          options: { input: `: ${mark}\nwhile sleep 1; do echo ${mark}; done` },
        },
      ],
      {
        timeoutMs: 60_000,
        signal: stop.signal,
      },
    )) as AsyncIterable<RunChunk>;
    const seen: RunChunk[] = [];
    await expect(
      (async () => {
        for await (const chunk of stream) if (seen.push(chunk) === 2) stop.abort();
      })(),
    ).rejects.toThrow();
    expect(seen[0]).toEqual({ out: `${mark}\n` });
    await expect
      .poll(() => onHost('docker ps -q --filter label=labstead.helper=run | wc -l'), {
        timeout: 15_000,
        interval: 500,
      })
      .toBe('0');
  }, 60_000);
});
