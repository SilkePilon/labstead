import { HostError, HttpError } from '@labstead/sdk';

const codeOf = (error: unknown) => (error instanceof HostError ? error.code : undefined);

export const explain =
  (texts: Partial<Record<string, string>>) =>
  (error: unknown): never => {
    const code = codeOf(error);
    const text = code && texts[code];
    if (!text) throw error;
    throw new HostError(code, text);
  };

export const bodyOf = (error: unknown): Record<string, unknown> => {
  if (!(error instanceof HttpError)) return {};
  try {
    const body = JSON.parse(error.text) as unknown;
    return body !== null && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};
