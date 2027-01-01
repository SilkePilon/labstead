interface Program {
  name: string;
  user?: string;
  cpu: number;
  memory: number;
  processes: number;
}

export function readTop(text: string, most = 20): Record<string, string | number>[] {
  const programs = new Map<string, Program>();
  for (const line of text.split('\n')) {
    const [, user, cpu, memory, command] = /^\s*\d+\s+(\S+)\s+([\d.,]+)\s+(\d+)\s+(.+)$/.exec(line) ?? [];
    if (!command || command.startsWith('[')) continue;
    const name = command.trim().split('/').at(-1)!;
    const program = programs.get(name) ?? { name, cpu: 0, memory: 0, processes: 0, ...(user === '-' ? {} : { user }) };
    program.cpu += Number(cpu!.replace(',', '.'));
    program.memory += Number(memory) * 1024;
    program.processes++;
    programs.set(name, program);
  }
  const all = [...programs.values()].map((one) => ({ ...one, cpu: Math.round(Math.min(100, one.cpu) * 10) / 10 }));
  const byMemory = all.toSorted((a, b) => b.memory - a.memory).slice(0, most / 2);
  const byCpu = all.filter((one) => one.cpu > 0 && !byMemory.includes(one)).sort((a, b) => b.cpu - a.cpu);
  return [...byMemory, ...byCpu.slice(0, most / 2)];
}
