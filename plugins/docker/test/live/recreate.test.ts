import type { Setup } from '@labstead/sdk';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { bb, hostName, inspect, onHost } from './host.ts';
import { openLive } from './stage.ts';

const name = 'labstead-plain-full';
const podman = hostName.includes('podman');
const create = `
docker rm -f $(docker ps -aq --filter name=labstead-plain) 2>/dev/null
docker network create --subnet 10.177.77.0/24 labstead-plain-one 2>/dev/null
docker network create --subnet 10.177.78.0/24 labstead-plain-two 2>/dev/null
docker pull -q ${bb}:1.38 >/dev/null; docker pull -q ${bb}:1.37 >/dev/null
mkdir -p /opt/labstead-test/plain
docker run -d --name labstead-plain-db --stop-signal KILL ${bb}:1.38 sleep 100000
docker create --name ${name} --hostname fancy ${podman ? '' : '--domainname lab.example'} --network labstead-plain-one --ip 10.177.77.50 --mac-address 02:42:ac:1f:4d:32 \
 --network-alias plainalias -e COLOR=blue -e 'SPACE=a b' -p 127.0.0.1:39181:80 -p 39182:81/udp \
 -v /opt/labstead-test/plain:/bound:ro -v labstead-plain-data:/data -v /nameless --tmpfs /scratch:size=1m \
 --mount type=volume,src=labstead-plain-more,dst=/more,readonly \
 --label one=1 --label com.centurylinklabs.watchtower.enable=false --memory 48m --memory-swap 96m --memory-reservation 16m --cpus 0.75 --pids-limit 50 \
 --device /dev/null:/dev/zeroish --cap-add NET_ADMIN --cap-drop MKNOD --security-opt no-new-privileges --sysctl net.ipv4.ip_forward=1 --ulimit nofile=1000:2000 \
 --health-cmd 'true' --health-interval 1s --health-retries 4 --log-driver json-file --log-opt max-size=1m --restart on-failure:3 --init --stop-timeout 2 \
 --dns 9.9.9.9 --add-host nas:192.0.2.5 --shm-size 32m --read-only --user 0:0 --workdir /tmp --entrypoint sh ${bb}:1.38 -c 'sleep 100000'
docker network connect --alias second --ip 10.177.78.60 labstead-plain-two ${name}
docker start ${name}
docker run -d --name labstead-plain-rider --stop-signal KILL --network container:${name} ${bb}:1.38 sleep 100000
docker exec ${name} sh -c 'echo kept > /nameless/file'`;

const names = (list?: string[]) => list?.filter((dns) => !/^[0-9a-f]{12}$/.test(dns)).sort();
const clean = ({ Config, HostConfig, NetworkSettings, Mounts, Path, Args }: any) => ({
  Config: {
    ...Config,
    Image: undefined,
    CreateCommand: undefined,
    Umask: undefined,
    sdNotifyMode: undefined,
    Env: [...Config.Env].sort(),
  },
  HostConfig: {
    ...HostConfig,
    Binds: undefined,
    ContainerIDFile: undefined,
    HostsFile: undefined,
    LogConfig: { ...HostConfig.LogConfig, Path: undefined },
  },
  Path,
  Args,
  Mounts: Mounts.map(({ Mode: _mode, ...mount }: any) => mount).sort((a: any, b: any) =>
    a.Destination.localeCompare(b.Destination),
  ),
  Networks: Object.fromEntries(
    Object.entries(NetworkSettings.Networks).map(([key, one]: any) => [
      key,
      {
        ...one,
        EndpointID: undefined,
        NetworkID: undefined,
        DNSNames: names(one.DNSNames),
        Aliases: names(one.Aliases),
        ...(key.endsWith('two') ? { MacAddress: undefined, ...(podman ? { IPAddress: undefined } : {}) } : {}),
      },
    ]),
  ),
});

describe.skipIf(!process.env.DOCKER_LAB)('container without a Compose file', () => {
  let stage: Awaited<ReturnType<typeof openLive>>;
  const apply = (change: Partial<Setup>, id = name) =>
    stage.call(['setup', 'apply'], [{ item: stage.one('part', id), change, files: [] }], { timeoutMs: 100_000 });
  beforeAll(async () => {
    await onHost(create);
    stage = await openLive();
    await stage.collect('containers');
  }, 90_000);
  afterAll(async () => {
    await onHost(
      'docker rm -fv $(docker ps -aq --filter name=labstead-plain); docker volume rm labstead-plain-data labstead-plain-more; docker network rm labstead-plain-one labstead-plain-two; rm -rf /opt/labstead-test/plain',
    );
    await stage?.close();
  }, 60_000);

  test('keeps everything except the image, and brings riders along', async () => {
    const before = await inspect(name);
    await apply({ image: `${bb}:1.37` });
    const after = await inspect(name);
    expect(after.Id).not.toBe(before.Id);
    expect(after.Config.Image).toBe(`${bb}:1.37`);
    expect(clean(after)).toEqual(clean(before));
    expect(await onHost(`docker exec ${name} cat /nameless/file`)).toBe('kept');
    const rider = await inspect('labstead-plain-rider');
    expect(rider.HostConfig.NetworkMode).toMatch(new RegExp(`^container:(${after.Id}|${name})$`));
    expect(rider.State.Running).toBe(true);
    expect(await onHost('docker ps -a --format {{.Names}} | grep before-change || true')).toBe('');
  }, 110_000);

  test('goes back when the new version does not start, and changes limits without a restart', async () => {
    await stage.collect('containers');
    const before = await inspect(name);
    await expect(apply({ image: 'public.ecr.aws/docker/library/hello-world:latest' })).rejects.toThrow(
      /The old version runs again/,
    );
    const back = await inspect(name);
    expect(back.Id).toBe(before.Id);
    expect(back.State.Running).toBe(true);
    await stage.collect('containers');
    await apply({ memory: 80 * 2 ** 20, cpu: 1.25 });
    const limited = await inspect(name);
    expect(limited.State.StartedAt).toBe(back.State.StartedAt);
    expect(limited.HostConfig).toMatchObject({ Memory: 80 * 2 ** 20, NanoCpus: 1.25e9 });
  }, 110_000);
});
