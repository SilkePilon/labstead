import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, test } from 'vitest';

const command = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const pool = fileURLToPath(new URL('./plugins/pool', import.meta.url));
const run = promisify(execFile);
const server = createServer((request, response) => {
  const found = request.url === '/status' || request.method === 'POST';
  response.writeHead(found ? 200 : 404, { 'content-type': 'application/json' });
  response.end(JSON.stringify({ version: '2.1.0', fahrenheit: 82.4 }));
});
let address: string;

beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => void server.close());

const attempt = (...args: string[]) =>
  run(process.execPath, [command, 'try', pool, '--field', `address=${address}`, ...args], { timeout: 20_000 });

test('prints what a plugin collects', async () => {
  const { stdout } = await attempt();
  expect(stdout).toContain('Connected  2.1.0');
  expect(stdout).toMatch(/pool\s+Pool\s+water 28/);
});

test('waits for the refresh that an action asks for', async () => {
  const { stdout } = await attempt('--action', 'heat:pool');
  expect(stdout).toContain('heat:pool done');
  expect(stdout).toMatch(/pool\s+Pool\s+water 28/);
  expect(stdout).not.toContain('BOX_');
});

test('ends with an error when the service does not answer', async () => {
  const failed = run(process.execPath, [command, 'try', pool, '--field', 'address=http://127.0.0.1:1'], {
    timeout: 20_000,
  });
  await expect(failed).rejects.toMatchObject({ code: 1, stdout: expect.stringContaining('the connection is refused') });
});
