export async function inTurn<T, R>(
  list: readonly T[],
  most: number,
  run: (one: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(list.length);
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const index = next++;
      results[index] = await run(list[index]!, index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(most, list.length) }, worker));
  return results;
}

export async function firstOf<T, R>(
  list: readonly T[],
  run: (one: T, signal: AbortSignal) => Promise<R | null>,
): Promise<R | null> {
  const stopper = new AbortController();
  const all = list.map((one) => run(one, stopper.signal).catch(() => null));
  try {
    for (const one of all) {
      const result = await one;
      if (result !== null) return result;
    }
    return null;
  } finally {
    stopper.abort();
  }
}
