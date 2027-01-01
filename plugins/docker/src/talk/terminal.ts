import type { Item, Shell } from '@labstead/sdk';
import { findTarget } from '../act/find.ts';
import { explain, isDenied } from '../engine/errors.ts';
import type { AnyLab } from '../engine/types.ts';
import { Archive } from '../host/files.ts';
import { openHostShell } from '../host/runner.ts';

const shells = [
  '/bin/bash',
  '/usr/bin/bash',
  '/bin/zsh',
  '/usr/bin/zsh',
  '/bin/ash',
  '/bin/sh',
  '/usr/bin/sh',
  '/busybox/sh',
];

export async function findShell(lab: AnyLab, id: string, name: string): Promise<string[]> {
  const archive = new Archive(lab, id);
  const found = await Promise.all(shells.map(async (path) => ((await archive.stat(path)) ? path : undefined))).catch(
    (error) => {
      if (isDenied(error) || /\(403\)/.test(String(error))) return ['/bin/sh'];
      throw error;
    },
  );
  const shell = found.find(Boolean);
  if (shell) return [shell];
  if (await archive.stat('/bin/busybox')) return ['/bin/busybox', 'sh'];
  throw new Error(`The image of ${name} has no shell, so there is no terminal`);
}

export async function openTerminal(
  lab: AnyLab,
  { item, cols, rows }: { item: Item; cols: number; rows: number },
): Promise<Shell> {
  if (item.kind === 'machine') return openHostShell(lab, cols, rows);
  const { main } = await findTarget(lab, item);
  const { Id, State } = main.seen;
  if (State !== 'running') throw new Error(`${main.name} does not run, so there is no terminal`);
  const command = await findShell(lab, Id, main.name);
  try {
    const exec = await lab.post<{ Id: string }>(`/containers/${Id}/exec`, {
      AttachStdin: true,
      AttachStdout: true,
      AttachStderr: true,
      Tty: true,
      Env: ['TERM=xterm-256color', 'COLORTERM=truecolor'],
      Cmd: command,
      ConsoleSize: [rows, cols],
    });
    const pipe = await lab.upgrade(`/exec/${exec.Id}/start`, {
      method: 'POST',
      json: { Detach: false, Tty: true, ConsoleSize: [rows, cols] },
    });
    const resize = async (width: number, height: number) => {
      await lab.post(`/exec/${exec.Id}/resize`, undefined, {
        query: { w: width, h: height },
        ok: [400, 404, 409, 500],
      });
    };
    await resize(cols, rows);
    return Object.assign(pipe, { resize });
  } catch (error) {
    throw explain(error, `Terminal of ${main.name}`, 'CONTAINERS=1 and EXEC=1');
  }
}
