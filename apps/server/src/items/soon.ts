export const createSoon = (ms: number, run: () => void) => {
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  const fire = () => {
    timer = null;
    run();
  };
  const soon = () => {
    if (timer === null && !stopped) timer = setTimeout(fire, ms).unref();
  };
  const stop = () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
  };
  return Object.assign(soon, { stop });
};
