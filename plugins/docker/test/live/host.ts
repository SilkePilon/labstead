import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);
export const hostName = process.env.DOCKER_LAB_HOST ?? 'labstead-docker';
export const bb = 'public.ecr.aws/docker/library/busybox';

export async function onHost(script: string): Promise<string> {
  const { stdout } = await run('docker', ['exec', hostName, 'sh', '-c', script], { maxBuffer: 2 ** 26 });
  return stdout.trim();
}

export async function putFiles(folder: string, files: Record<string, string>): Promise<void> {
  const parts = Object.entries(files).map(([name, text]) => {
    const data = Buffer.from(text).toString('base64');
    const path = `${folder}/${name}`;
    return `mkdir -p "$(dirname ${path})" && echo ${data} | base64 -d > ${path}`;
  });
  await onHost(parts.join(' && '));
}
export const readText = (path: string) => onHost(`cat ${path}`);
export const inspect = async (name: string) => JSON.parse(await onHost(`docker inspect ${name}`))[0];
