import { createHash, createHmac, randomBytes } from 'node:crypto';
import { JSException, type JSValueHandle, type QuickJS } from 'quickjs-wasi';

const MAX_RANDOM = 65536;
const ALGORITHMS = new Set(['md5', 'sha1', 'sha256', 'sha512']);
const ENCODINGS = new Set(['hex', 'base64', 'base64url']);

type Native = (...handles: JSValueHandle[]) => JSValueHandle;

export const quiet =
  (native: Native): Native =>
  (...handles) => {
    try {
      return native(...handles);
    } catch (error) {
      if (error instanceof JSException) throw error;
      const plain = new TypeError('The value cannot be read');
      plain.stack = '';
      throw plain;
    }
  };

export const random = (vm: QuickJS) => (size: JSValueHandle) =>
  vm.newUint8Array(randomBytes(size.isNumber ? Math.min(Math.max(size.toNumber() | 0, 0), MAX_RANDOM) : 0));

export const digest =
  (vm: QuickJS) =>
  (...[algorithm, encoding, data, key]: JSValueHandle[]): JSValueHandle => {
    if (!algorithm?.isString || !encoding?.isString || !data) return vm.undefined;
    const name = algorithm.toString();
    if (!ALGORITHMS.has(name)) return vm.undefined;
    const state = key && !key.isUndefined ? createHmac(name, key.toUint8Array()) : createHash(name);
    const bytes = state.update(data.toUint8Array()).digest();
    const shape = encoding.toString();
    return ENCODINGS.has(shape) ? vm.newString(bytes.toString(shape as BufferEncoding)) : vm.newUint8Array(bytes);
  };
