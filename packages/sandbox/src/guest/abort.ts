type Listener = ((event: { type: 'abort'; target: AbortSignal }) => void) | { handleEvent(event: unknown): void };

const KEY = Symbol('create');

class Signal {
  aborted = false;
  reason: unknown = undefined;
  onabort: Listener | null = null;
  #listeners = new Map<Listener, boolean>();

  constructor(key?: symbol) {
    if (key !== KEY) throw new TypeError('Illegal constructor');
  }

  addEventListener(type: string, listener: Listener, options?: { once?: boolean } | boolean): void {
    if (type === 'abort' && listener)
      this.#listeners.set(listener, typeof options === 'object' && options.once === true);
  }

  removeEventListener(type: string, listener: Listener): void {
    if (type === 'abort') this.#listeners.delete(listener);
  }

  throwIfAborted(): void {
    if (this.aborted) throw this.reason;
  }

  static fire(signal: Signal, reason: unknown): void {
    if (signal.aborted) return;
    signal.aborted = true;
    signal.reason = reason ?? new DOMException('This operation was aborted', 'AbortError');
    const listeners = [...signal.#listeners.keys()];
    signal.#listeners.clear();
    if (signal.onabort) listeners.unshift(signal.onabort);
    const event = { type: 'abort', target: signal };
    for (const listener of listeners) {
      try {
        if (typeof listener === 'function') listener.call(signal as never, event as never);
        else listener.handleEvent(event);
      } catch (error) {
        console.error(error);
      }
    }
  }

  static abort(reason?: unknown): Signal {
    const signal = new Signal(KEY);
    fire(signal, reason);
    return signal;
  }

  static timeout(ms: number): Signal {
    const signal = new Signal(KEY);
    setTimeout(() => fire(signal, new DOMException('The operation timed out', 'TimeoutError')), ms);
    return signal;
  }

  static any(signals: Iterable<Signal>): Signal {
    const joined = new Signal(KEY);
    for (const signal of signals) {
      if (signal.aborted) fire(joined, signal.reason);
      else signal.addEventListener('abort', () => fire(joined, signal.reason), { once: true });
    }
    return joined;
  }
}

const { fire } = Signal;
Reflect.deleteProperty(Signal, 'fire');

class Controller {
  readonly signal = new Signal(KEY);

  abort(reason?: unknown): void {
    fire(this.signal, reason);
  }
}

Object.defineProperty(Signal, 'name', { value: 'AbortSignal' });
Object.defineProperty(Controller, 'name', { value: 'AbortController' });

export const GuestAbortController = Controller as unknown as typeof AbortController;
export const GuestAbortSignal = Signal as unknown as typeof AbortSignal;
