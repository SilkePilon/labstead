import type { TerminalInput } from '@labstead/protocol';

const answers: Record<string, string> = {
  ls: '\x1b[34mbin\x1b[0m  \x1b[34mconfig\x1b[0m  \x1b[34mdata\x1b[0m  entrypoint.sh',
  whoami: 'root',
  uptime: ' 21:40:12 up 9 days,  3:12,  0 users,  load average: 0.21, 0.18, 0.15',
  env: 'TZ=Europe/Berlin\r\nPATH=/usr/local/bin:/usr/bin:/bin\r\nHOME=/root',
  help: 'This is the shell of the test server: ls, whoami, uptime, env, size, colors, clear, exit',
  colors: [0, 1, 2, 3, 4, 5, 6, 7].map((n) => `\x1b[3${n}m color ${n} \x1b[9${n}m bright ${n} \x1b[0m`).join('\r\n'),
};
export function shell(name: string, say: (text: string) => void, end: () => void) {
  const ask = () => say(`\x1b[32mroot@${name}\x1b[0m:\x1b[34m/\x1b[0m# `);
  let line = '';
  let size = '';
  ask();
  return (input: TerminalInput) => {
    if (input.type === 'size') return void (size = `${input.cols} columns, ${input.rows} rows`);
    for (const key of input.text) {
      if (key === '\r') {
        say('\r\n');
        const wanted = line.trim();
        line = '';
        if (wanted === 'exit') return end();
        if (wanted === 'clear') say('\x1b[2J\x1b[H');
        else if (wanted === 'size') say(`${size}\r\n`);
        else if (wanted) say(`${answers[wanted] ?? `sh: ${wanted}: not found`}\r\n`);
        ask();
      } else if (key === '\x7f') {
        if (line) say('\b \b');
        line = line.slice(0, -1);
      } else if (key >= ' ') {
        line += key;
        say(key);
      }
    }
  };
}
