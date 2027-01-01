export type BoxErrorCode =
  | 'BOX_LOAD'
  | 'BOX_TIMEOUT'
  | 'BOX_ABORTED'
  | 'BOX_SLICE'
  | 'BOX_RUNAWAY'
  | 'BOX_STUCK'
  | 'BOX_MEMORY'
  | 'BOX_STACK'
  | 'BOX_LIMIT'
  | 'BOX_RESTARTED'
  | 'BOX_CLOSED'
  | 'BOX_BROKEN'
  | 'BOX_ENGINE';

export class BoxError extends Error {
  override name = 'BoxError';
  readonly code: BoxErrorCode;

  constructor(code: BoxErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
  }
}

export class PluginError extends Error {
  readonly code: string | undefined;
  readonly details: unknown;

  constructor(name: string, message: string, code?: string, details?: unknown) {
    super(message);
    this.name = name;
    this.code = code;
    this.details = details;
  }
}
