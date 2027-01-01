import { type FaultCode, HostError, isFault } from '@labstead/sdk/runtime';

const codes: Record<string, [FaultCode, string]> = {
  ENOTFOUND: ['name', 'The name cannot be found'],
  EAI_AGAIN: ['name', 'The name server does not answer'],
  EAI_NODATA: ['name', 'The name has no address'],
  ECONNREFUSED: ['refused', 'The connection is refused'],
  ETIMEDOUT: ['timeout', 'No answer in time'],
  EHOSTUNREACH: ['connect', 'The machine cannot be reached'],
  ENETUNREACH: ['connect', 'The network cannot be reached'],
  EHOSTDOWN: ['connect', 'The machine cannot be reached'],
  ECONNRESET: ['connect', 'The connection was closed'],
  EPIPE: ['connect', 'The connection was closed'],
  ERR_STREAM_PREMATURE_CLOSE: ['connect', 'The connection was closed'],
  ABORT_ERR: ['stopped', 'Stopped'],
  ENOENT: ['missing', 'The socket does not exist'],
  EACCES: ['denied', 'There is no permission to use the socket'],
  EPROTO: ['connect', 'The address does not speak HTTPS'],
  ERR_SSL_WRONG_VERSION_NUMBER: ['connect', 'The address does not speak HTTPS'],
  ERR_SSL_PACKET_LENGTH_TOO_LONG: ['connect', 'The address does not speak HTTPS'],
  Z_DATA_ERROR: ['answer', 'The answer cannot be unpacked'],
  ERR__ERROR_FORMAT_PADDING_1: ['answer', 'The answer cannot be unpacked'],
};

function look(error: unknown): string {
  const { code, errors } = error as { code?: unknown; errors?: unknown[] };
  if (typeof code === 'string') return code;
  return Array.isArray(errors) && errors.length > 0 ? look(errors[0]) : '';
}

export function asFault(error: unknown, where: string): HostError {
  if (error instanceof HostError) return error;
  const code = look(error);
  if (isFault(code)) return new HostError(code, (error as Error).message);
  const known = codes[code];
  if (known) {
    const text = `${where}: ${known[1].charAt(0).toLowerCase()}${known[1].slice(1)}`;
    return new HostError(known[0], text, code === 'EAI_AGAIN' ? { silent: true } : undefined);
  }
  if (code.startsWith('ERR_INVALID_') || code === 'ERR_UNESCAPED_CHARACTERS') {
    return new HostError('input', `${where}: the request has a header or path that is not possible`);
  }
  if (code.startsWith('HPE_')) return new HostError('answer', `${where} does not speak HTTP`);
  if (code.startsWith('ERR_SSL')) return new HostError('certificate', `${where}: a secure connection is not possible`);
  return new HostError('connect', `${where}: the connection failed${code ? ` (${code})` : ''}`);
}

export function stopReason(signal: AbortSignal): HostError {
  const { reason } = signal;
  if (reason instanceof HostError) return reason;
  const code = (reason as { code?: unknown } | undefined)?.code;
  if (isFault(code)) return new HostError(code);
  if ((reason as Error | undefined)?.name === 'TimeoutError') return new HostError('timeout');
  return new HostError('stopped');
}
