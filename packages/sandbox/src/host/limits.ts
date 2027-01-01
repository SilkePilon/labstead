import type { BoxLimits } from '../shared/protocol.ts';
import type { Limits } from '../types.ts';

const MB = 2 ** 20;

export const DEFAULT_LIMITS: Limits = { memoryMb: 64, stackKb: 256, sliceMs: 250, messageMb: 4 };

const RANGES: Record<keyof Limits, [number, number]> = {
  memoryMb: [2, 1024],
  stackKb: [32, 512],
  sliceMs: [10, 10_000],
  messageMb: [0.1, 64],
};

export function readLimits(wanted: Partial<Limits> = {}): BoxLimits {
  const limits = { ...DEFAULT_LIMITS, ...wanted };
  for (const [name, [low, high]] of Object.entries(RANGES)) {
    const value = limits[name as keyof Limits];
    if (!(value >= low && value <= high)) throw new RangeError(`${name} must be between ${low} and ${high}`);
  }
  return {
    memoryBytes: Math.round(limits.memoryMb * MB),
    stackBytes: Math.round(limits.stackKb * 1024),
    sliceMs: limits.sliceMs,
    messageBytes: Math.round(limits.messageMb * MB),
  };
}
