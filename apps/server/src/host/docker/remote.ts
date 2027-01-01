import type { Duplex } from 'node:stream';
import { HostError } from '@labstead/sdk/runtime';
import type { SshLine } from '../ssh/line.ts';
import { quote } from '../ssh/quote.ts';

type Way = (signal: AbortSignal) => Promise<Duplex>;

const PROBE_MS = 10_000;

function answers(stream: Duplex): Promise<boolean> {
  return new Promise((resolve) => {
    let text = '';
    const finish = (good: boolean) => {
      clearTimeout(timer);
      stream.destroy();
      resolve(good);
    };
    const timer = setTimeout(() => finish(false), PROBE_MS);
    stream.on('data', (chunk) => {
      text += chunk;
      if (text.length >= 5) finish(text.startsWith('HTTP/'));
    });
    stream.on('error', () => finish(false)).on('close', () => finish(false));
    stream.write('GET /_ping HTTP/1.1\r\nHost: docker\r\nConnection: close\r\n\r\n');
  });
}

export function remoteDocker(ssh: SshLine, path: string | undefined): Way {
  const forwarded =
    (to: string): Way =>
    (signal) =>
      ssh.forward(to, signal);
  const command = `docker${path ? ` --host ${quote(`unix://${path}`)}` : ''} system dial-stdio`;
  const dialed: Way = (signal) => ssh.duplex(command, signal);
  const ways = path
    ? [forwarded(path), dialed]
    : [forwarded('/var/run/docker.sock'), dialed, forwarded('/run/podman/podman.sock')];
  let chosen: Promise<Way> | undefined;

  const choose = async (signal: AbortSignal): Promise<Way> => {
    for (const way of ways) {
      try {
        if (await answers(await way(signal))) return way;
      } catch (error) {
        if (signal.aborted || ['login', 'changed', 'timeout', 'name', 'refused'].includes((error as HostError).code))
          throw error;
      }
    }
    throw new HostError(
      'connect',
      `${ssh.name}: Docker does not answer there. The user may not be allowed to use the Docker socket`,
    );
  };

  return async (signal) => {
    chosen ??= choose(signal).catch((error) => {
      chosen = undefined;
      throw error;
    });
    return (await chosen)(signal);
  };
}
