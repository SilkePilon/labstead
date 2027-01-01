import { HttpError } from '@labstead/sdk';

export const statusOf = (error: unknown) => (error instanceof HttpError ? error.status : undefined);
export const isMissing = (error: unknown) => statusOf(error) === 404;
export const isDenied = (error: unknown) => [401, 403, 405].includes(statusOf(error) ?? 0);

export function said(error: unknown): string {
  if (error instanceof HttpError) {
    try {
      const { message } = JSON.parse(error.text) as { message?: string };
      if (message) return message;
    } catch {
      return error.message;
    }
  }
  return error instanceof Error ? error.message : String(error);
}

const known: [RegExp, (found: RegExpExecArray) => string][] = [
  [/port is already allocated|address already in use/i, () => 'Another program already uses a port of this container'],
  [
    /(?:No such image|manifest for (\S+) not found|manifest unknown)/i,
    () => 'The image does not exist in the registry',
  ],
  [
    /pull access denied|unauthorized|authentication required/i,
    () => 'The registry does not allow this image without a login',
  ],
  [/toomanyrequests|rate limit/i, () => 'The registry allows no more downloads for now. Try again in an hour'],
  [/no space left on device/i, () => 'The disk of the machine is full'],
  [
    /executable file not found|exec: .*no such file or directory/i,
    () => 'The start command does not exist in the image',
  ],
  [/error gathering device information.*"([^"]+)"/i, ([, device]) => `The device ${device} is not connected`],
  [/bind source path does not exist: (\S+)/i, ([, path]) => `The folder ${path} does not exist on the machine`],
  [/network (\S+) not found/i, ([, network]) => `The network ${network} does not exist anymore`],
  [/removal of container .* is already in progress/i, () => 'The container is already being removed'],
];

export function explain(error: unknown, doing: string, setting = 'CONTAINERS=1 and IMAGES=1'): Error {
  if (isDenied(error))
    return new Error(`${doing} is not allowed by the connection. For a socket proxy, set POST=1, ${setting}`, {
      cause: error,
    });
  const text = said(error);
  for (const [pattern, say] of known) {
    const found = pattern.exec(text);
    if (found) return new Error(`${doing}: ${say(found)}`, { cause: error });
  }
  return new Error(`${doing}: ${text}`, { cause: error });
}
