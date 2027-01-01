export interface Clients {
  faults: string[];
  close(): { requests: number; messages: number; apps: number };
}

const topics = [
  'items:app',
  'items:machine',
  'items:volume',
  'issues',
  'tasks',
  'boards',
  'plugins',
  'settings',
  'updates',
];
const VISIT_EVERY_MS = 3000;

export const openClients = async (address: string, count: number): Promise<Clients> => {
  const faults: string[] = [];
  const stop = new AbortController();
  const { signal } = stop;
  let requests = 0;
  let messages = 0;
  const apps = new Set<string>();

  const get = async (path: string) => {
    requests++;
    const answer = await fetch(address + path, { signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) });
    const text = await answer.text();
    if (!answer.ok) throw new Error(`GET ${path} answered ${answer.status} ${text.slice(0, 200)}`);
    return text;
  };
  const guard = (work: Promise<unknown>) =>
    work.catch((error: unknown) => {
      if (!signal.aborted) faults.push(error instanceof Error ? error.message : String(error));
    });

  const visit = async () => {
    const page = await get('/');
    const files = [...page.matchAll(/(?:src|href)="(\/_next\/[^"]+)"/g)].map(([, path]) => path!);
    if (files.length === 0) throw new Error('The page has no scripts');
    await Promise.all([...new Set(files)].map(get));
    await get('/api/boot');
  };
  const readApps = (part: string) => {
    const data = /^data: (.*)$/m.exec(part)?.[1];
    if (!data?.includes('"items:app"')) return;
    const { set = [] } = JSON.parse(data) as { set?: { id: string }[] };
    for (const { id } of set) apps.add(id);
  };
  const listen = async () => {
    const answer = await fetch(`${address}/api/live?topics=${topics.join(',')}`, { signal });
    if (!answer.ok || !answer.body) throw new Error(`Live data answered ${answer.status}`);
    let rest = '';
    for await (const chunk of answer.body.pipeThrough(new TextDecoderStream())) {
      const parts = (rest + chunk).split('\n\n');
      rest = parts.pop() ?? '';
      messages += parts.length;
      for (const part of parts) readApps(part);
    }
  };

  const all = Array.from({ length: count }, async () => {
    await guard(visit());
    void guard(listen());
  });
  await Promise.all(all);
  const timer = setInterval(() => void guard(visit()), VISIT_EVERY_MS);
  return {
    faults,
    close() {
      clearInterval(timer);
      stop.abort();
      return { requests, messages, apps: apps.size };
    },
  };
};
