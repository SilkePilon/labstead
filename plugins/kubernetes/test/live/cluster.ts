import { readFileSync } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBuilder } from '@labstead/kit/build';
import { tryPlugin } from '@labstead/kit/try';
import type { RunResult } from '@labstead/sdk';
import { HostError } from '@labstead/sdk/runtime';

const path = process.env.LABSTEAD_TEST_CLUSTER;
export const kubeconfig = path ? readFileSync(path, 'utf8') : undefined;

const labPath = process.env.LABSTEAD_TEST_LAB;
export const labConfig = labPath ? readFileSync(labPath, 'utf8') : undefined;

export interface ClusterOptions {
  folder?: string;
  config?: string;
  settings?: Record<string, string>;
  repos?: Record<string, string>;
  items?: (kind: string) => object[];
}

const reposIn = (repos: Record<string, string>) => {
  const folderFor = (url: string) => {
    const folder = repos[url];
    if (!folder) throw new HostError('missing', `There is no connection for ${url}`);
    return folder;
  };
  return {
    tree: async (url: string, { path = '' }: { path?: string } = {}) => {
      const folder = folderFor(url);
      const names = await readdir(join(folder, path), { recursive: true, withFileTypes: true });
      return Promise.all(
        names
          .filter((name) => name.isFile())
          .map(async (name) => {
            const full = join(name.parentPath, name.name);
            return { path: relative(folder, full), size: (await stat(full)).size };
          }),
      );
    },
    read: (url: string, path: string) => readFile(join(folderFor(url), path), 'utf8'),
  };
};

export async function openCluster({
  folder = '../../',
  config = kubeconfig!,
  settings = {},
  repos = {},
  items,
}: ClusterOptions = {}) {
  const builder = createBuilder();
  const built = await builder.build(fileURLToPath(new URL(folder, import.meta.url)));
  await builder.close();
  const { connect } = built.plugin;
  if (built.plugin.needs && connect)
    Object.assign(connect, { via: 'kubernetes', fields: { kubeconfig: { type: 'secret' } } });
  const steps: string[] = [];
  const logs: string[] = [];
  const published: string[][] = [];
  const calls: string[] = [];
  const stage = await tryPlugin({
    built,
    fields: { kubeconfig: config },
    settings,
    wrap: (network) => ({
      close: () => network.close(),
      ask: async (call, callbacks) => {
        if (call.name === 'items' && items) return items(String(call.args[0])) as never;
        if (call.name.startsWith('http.')) calls.push(String(call.args[0]));
        const git = reposIn(repos);
        if (call.name === 'git.tree') return (await git.tree(...(call.args as [string, object]))) as never;
        if (call.name === 'git.read') return (await git.read(...(call.args as [string, string]))) as never;
        return network.ask(call, callbacks);
      },
    }),
    onStep: (text) => steps.push(text),
    onLog: ({ text }) => logs.push(text),
    onPublish: ({ items }) => published.push(Object.keys(items)),
  });
  const closing = new AbortController();
  let watching: Promise<unknown> | undefined;
  return {
    stage,
    steps,
    logs,
    published,
    calls,
    watch: () => {
      watching = stage.watch(closing.signal).catch(() => {});
    },
    item: (kind: string, id: string) => stage.one(kind, id),
    collect: (id: string) => stage.collect(id),
    call: <T>(name: string, args: object, timeoutMs = 60_000) =>
      stage.call(name.split('.'), [args], { timeoutMs }) as Promise<T>,
    async run(item: object, command: string, options: object = {}): Promise<RunResult> {
      const result = { code: -1, out: '', err: '' };
      const chunks = (await stage.call(['runner', 'run'], [{ item, command, options }], {
        timeoutMs: 120_000,
      })) as AsyncIterable<Partial<RunResult>>;
      for await (const { code, out = '', err = '' } of chunks) {
        if (code !== undefined) result.code = code;
        result.out += out;
        result.err += err;
      }
      return result;
    },
    async close() {
      closing.abort();
      await watching;
      await stage.close();
    },
  };
}
export type OpenCluster = Awaited<ReturnType<typeof openCluster>>;
