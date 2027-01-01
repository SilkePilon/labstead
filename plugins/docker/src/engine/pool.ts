export async function each<T, R>(list: readonly T[], run: (one: T) => Promise<R>, width = 12): Promise<R[]> {
  const results = new Array<R>(list.length);
  let next = 0;
  const work = async () => {
    while (next < list.length) {
      const index = next++;
      results[index] = await run(list[index]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, work));
  return results;
}
