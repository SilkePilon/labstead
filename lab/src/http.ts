export type Call = {
  method?: string;
  headers?: Record<string, string>;
  json?: unknown;
  form?: Record<string, string>;
  body?: BodyInit;
  accept?: number[];
  seconds?: number;
};

export type Reply = { status: number; headers: Headers; text: string; json: any };

export async function call(url: string, options: Call = {}): Promise<Reply> {
  const headers: Record<string, string> = { ...options.headers };
  let body = options.body;
  if (options.json !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(options.json);
  }
  if (options.form) body = new URLSearchParams(options.form);
  const response = await fetch(url, {
    method: options.method ?? (body === undefined ? 'GET' : 'POST'),
    headers,
    body,
    redirect: 'manual',
    signal: AbortSignal.timeout((options.seconds ?? 60) * 1000),
  });
  const text = await response.text();
  if (!response.ok && !options.accept?.includes(response.status)) {
    throw new Error(
      `${options.method ?? 'request'} ${new URL(url).pathname} answered ${response.status}: ${text.slice(0, 300)}`,
    );
  }
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status, headers: response.headers, text, json };
}

export async function answers(url: string, statuses = [200]): Promise<boolean> {
  const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
  await response.body?.cancel();
  return statuses.includes(response.status);
}
