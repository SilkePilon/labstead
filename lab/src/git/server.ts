import { call } from '../http.ts';
import { addresses, ensureNetwork, networkName } from '../network.ts';
import { named } from '../paths.ts';
import { attempt, docker, run } from '../shell.ts';
import { newSecret, readState, updateState } from '../state.ts';
import { waitFor } from '../wait.ts';

const container = named('git');
const volume = named('git-data');
const port = 23030;
export const gitUrl = `http://127.0.0.1:${port}`;
export const gitNetworkUrl = `http://${addresses.git}:3000`;

const forgejo = (args: string[]) => docker(['exec', '-u', 'git', container, 'forgejo', ...args]);

export async function startGitServer(): Promise<void> {
  await ensureNetwork();
  if ((await attempt('docker', ['start', container])).code !== 0) {
    await docker([
      'run',
      '-d',
      '--name',
      container,
      '--hostname',
      'git',
      '--network',
      networkName,
      '--ip',
      addresses.git,
      '--memory',
      '512m',
      '-p',
      `127.0.0.1:${port}:3000`,
      '-v',
      `${volume}:/data`,
      '-e',
      'FORGEJO__security__INSTALL_LOCK=true',
      '-e',
      `FORGEJO__server__ROOT_URL=${gitNetworkUrl}/`,
      '-e',
      'FORGEJO__service__DISABLE_REGISTRATION=true',
      '-e',
      'FORGEJO__actions__ENABLED=false',
      '-e',
      'FORGEJO__cron__ENABLED=false',
      'codeberg.org/forgejo/forgejo:17.0.4',
    ]);
  }
  await waitFor('Git server', 120, async () => (await call(`${gitUrl}/api/healthz`, { seconds: 5 })).status === 200);
  if ((await readState()).git?.token) return;
  const password = newSecret();
  await forgejo([
    'admin',
    'user',
    'create',
    '--admin',
    '--username',
    'alex',
    '--password',
    password,
    '--email',
    'alex@example.com',
    '--must-change-password=false',
  ]);
  const token = (
    await forgejo([
      'admin',
      'user',
      'generate-access-token',
      '--username',
      'alex',
      '--token-name',
      'labstead',
      '--scopes',
      'all',
      '--raw',
    ])
  )
    .split('\n')
    .at(-1)!
    .trim();
  await updateState((state) => {
    state.git = { url: gitUrl, networkUrl: gitNetworkUrl, username: 'alex', password, token, repos: {} };
  });
}

export async function createRepo(name: string, folder: string): Promise<void> {
  const { token } = (await readState()).git;
  const headers = { authorization: `token ${token}` };
  const found = await call(`${gitUrl}/api/v1/repos/alex/${name}`, { headers, accept: [404] });
  if (found.status === 200 && !found.json.empty) return;
  if (found.status === 404)
    await call(`${gitUrl}/api/v1/user/repos`, { headers, json: { name, default_branch: 'main', private: false } });
  await pushFolder(name, folder, token);
  await updateState((state) => {
    state.git.repos = { ...state.git.repos, [name]: `${gitNetworkUrl}/alex/${name}.git` };
  });
}

export async function deleteRepo(name: string): Promise<void> {
  if (!(await readState()).git) return;
  await startGitServer();
  const { token } = (await readState()).git;
  await call(`${gitUrl}/api/v1/repos/alex/${name}`, {
    method: 'DELETE',
    headers: { authorization: `token ${token}` },
    accept: [404],
  });
}

async function pushFolder(name: string, folder: string, token: string): Promise<void> {
  const target = `/tmp/${name}-seed`;
  await docker(['exec', container, 'rm', '-rf', target]);
  await docker(['cp', '-q', folder, `${container}:${target}`]);
  const script = [
    'set -e',
    `chown -R 0:0 ${target}`,
    `cd ${target}`,
    'git init -q -b main',
    'git add -A',
    'git -c user.name=Alex -c user.email=alex@example.com commit -q -m "feat: first apps"',
    `git -c http.extraHeader="Authorization: token $TOKEN" push -q http://127.0.0.1:3000/alex/${name}.git main`,
    `rm -rf ${target}`,
  ].join('\n');
  await run('docker', ['exec', '-i', '-e', `TOKEN=${token}`, '-e', 'HOME=/tmp', container, 'sh'], { input: script });
}

export async function stopGitServer(): Promise<void> {
  await attempt('docker', ['stop', '-t', '20', container]);
}

export async function removeGitServer(): Promise<void> {
  await attempt('docker', ['rm', '-f', container]);
  await attempt('docker', ['volume', 'rm', '-f', volume]);
  await updateState((state) => {
    delete state.git;
  });
}
