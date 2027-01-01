export const faults = {
  name: 'Name not found',
  refused: 'Connection refused',
  connect: 'Cannot connect',
  certificate: 'Certificate not trusted',
  changed: 'Certificate changed',
  login: 'Wrong key or password',
  denied: 'Not allowed',
  blocked: 'Address not in the list of this plugin',
  timeout: 'No answer in time',
  missing: 'Not found',
  large: 'Too large',
  limit: 'Too much at the same time',
  service: 'The service reports an error',
  answer: 'Unexpected answer',
  input: 'Wrong input',
  stopped: 'Stopped',
} as const;
export type FaultCode = keyof typeof faults;

export const isFault = (code: unknown): code is FaultCode => typeof code === 'string' && Object.hasOwn(faults, code);

export class HostError extends Error {
  override name = 'HostError';
  readonly code: FaultCode;
  readonly details: Record<string, unknown> | undefined;

  constructor(code: FaultCode, message: string = faults[code], details?: Record<string, unknown>) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

const codeOf = (status: number): FaultCode => {
  if (status === 401) return 'login';
  if (status === 403) return 'denied';
  if (status === 404 || status === 410) return 'missing';
  if (status === 408 || status === 504) return 'timeout';
  if (status === 413) return 'large';
  if (status === 429) return 'limit';
  if (status === 400 || status === 422) return 'input';
  return status >= 500 ? 'service' : 'answer';
};

export class HttpError extends HostError {
  override name = 'HttpError';

  constructor(status: number, message?: string, text = '') {
    const code = codeOf(status);
    super(code, message ?? `${faults[code]} (${status})`, { status, text });
  }

  get status(): number {
    return Number(this.details?.status);
  }

  get text(): string {
    return String(this.details?.text ?? '');
  }
}

export function restoreError(error: unknown): unknown {
  if (!(error instanceof Error) || error instanceof HostError) return error;
  if (!isFault((error as Partial<HostError>).code)) return error;
  return Object.setPrototypeOf(error, error.name === 'HttpError' ? HttpError.prototype : HostError.prototype);
}
