import type { Guide } from '@labstead/sdk';

export interface Around {
  name: string;
  product: string;
  fields: string[];
  address?: string;
  app?: {
    space?: string;
    image?: string;
    version?: string;
    chart?: string;
    chartVersion?: string;
    repo?: string;
    repoPath?: string;
    gitops?: unknown;
  };
  platform?: { name: string; type?: string; version?: string };
  machines?: string[];
}
const plain = (step: string) => step.replace(/\*([^*]+)\*/g, '"$1"');
const block = (title: string, lines: readonly (string | false | undefined)[]) => {
  const known = lines.filter((line): line is string => Boolean(line));
  return known.length ? [title, ...known, ''] : [];
};

export function agentPrompt(
  guide: Guide,
  { name, product, fields, address, app, platform, machines = [] }: Around,
): string {
  const chart = app?.chart && `, installed from the chart ${[app.chart, app.chartVersion].filter(Boolean).join(' ')}`;
  const place = platform && [platform.name, platform.version].filter(Boolean).join(' ');
  const goal = guide.get.charAt(0).toLowerCase() + guide.get.slice(1).replace(/^bout the /, 'bout the ');
  return [
    ...block('# Goal', [
      `Connect ${name} to ${product}, a dashboard for a homelab. The part to prepare: ${/^about /.test(goal) ? goal.replace(/^about /, '') : goal}.`,
    ]),
    ...block('# This setup', [
      place && `- ${name} runs on ${place}${app?.space ? `, in ${app.space}` : ''}${chart || ''}.`,
      app?.image && `- Image: ${[app.image, app.version].filter(Boolean).join(', version ')}`,
      machines.length > 0 && `- ${machines.length === 1 ? 'Machine' : 'Machines'}: ${machines.join(', ')}`,
      app?.repo &&
        `- Files in Git: ${app.repo}${app.repoPath ? `, folder ${app.repoPath}` : ''}${app.gitops ? '. Change it there, not in the cluster itself' : ''}`,
      address && `- Address: ${address}`,
    ]),
    ...block(
      '# Steps',
      guide.steps.map((step, i) => `${i + 1}. ${plain(step)}`),
    ),
    ...(guide.commands ?? []).flatMap(({ label, text, what }) => [
      `## ${label}`,
      ...(what ? [what] : []),
      '```',
      text,
      '```',
      '',
    ]),
    ...block('# Access', [
      `${guide.access}. Nothing more than that.`,
      guide.why && `${guide.why.replace(/\.?$/, '.')}`,
    ]),
    ...block('# Rules', [
      '- Look at the current configuration first. Leave out steps that are done already or do not fit this setup.',
      '- Show the planned change and wait for approval before changing anything.',
      '- Change only what these steps need, and say how to undo it.',
      '- Do not open the service to the internet, and do not weaken a login.',
      '- Do not print passwords, tokens or keys. Say where they are stored.',
      '- Leave steps that need a browser or a login to the person, and say what to click.',
      '- Check at the end that it works, and list what was not tested.',
    ]),
    ...block('# Result', [
      fields.length > 0 && `Tell where to find these fields of ${product}: ${fields.join(', ')}.`,
      `Documentation: ${guide.docs}`,
    ]),
  ]
    .join('\n')
    .trim();
}
