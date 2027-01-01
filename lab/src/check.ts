export type Check = [name: string, test: () => Promise<unknown>];

export async function runChecks(checks: Check[]): Promise<string[]> {
  return Promise.all(
    checks.map(async ([name, test]) => {
      try {
        const result = await test();
        return result ? `ok    ${name}${result === true ? '' : `: ${result}`}` : `FAIL  ${name}`;
      } catch (error) {
        return `FAIL  ${name}: ${error instanceof Error ? error.message : error}`;
      }
    }),
  );
}
