import type { AnyLab } from './types.ts';

interface Exec {
  ID: string;
  Running: boolean;
  ExitCode: number | null;
}

export async function readCode(lab: AnyLab, id: string): Promise<number> {
  for (let round = 0; round < 20; round++) {
    const { Running, ExitCode } = await lab.get<Exec>(`/exec/${id}/json`);
    if (!Running && ExitCode !== null) return ExitCode;
    await lab.sleep(100);
  }
  throw new Error('Docker does not say how the command ended');
}

export async function openExec(lab: AnyLab, container: string, exec: { Cmd: string[]; Env?: string[]; User?: string }) {
  const { Id } = await lab.post<{ Id: string }>(`/containers/${container}/exec`, {
    AttachStdin: true,
    AttachStdout: true,
    AttachStderr: true,
    Tty: false,
    ...exec,
  });
  const pipe = await lab.upgrade(`/exec/${Id}/start`, { method: 'POST', json: { Detach: false, Tty: false } });
  return { id: Id, pipe };
}
