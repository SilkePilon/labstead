import type { Card } from './view.ts';

export const promptOf = (
  { pending, waiting }: Card,
  { git, platform, log = [] }: { git: boolean; platform?: string; log?: string[] },
): string => {
  const { target, installed, available, offer, notes } = pending;
  const list = (title: string, lines: readonly string[]) =>
    lines.length ? [title, ...lines.map((line) => `- ${line}`), ''] : [];
  const asks = [
    ...(notes?.signals.settings ?? [])
      .filter(({ name }) => waiting.checks.some(({ note }) => note?.includes(name)))
      .map(({ name, text }) => `${name}: ${text}`),
    ...(pending.found?.retired
      ? [
          `The image ${offer?.images[0]?.source ?? pending.wanted?.source} gets no updates anymore: ${pending.found.retired.note ?? pending.found.retired.text}. Replace it with its successor.`,
        ]
      : []),
    ...(notes?.signals.breaking ?? []).slice(0, 10),
  ];
  const images = offer?.images.map(({ image }) => `Set the image to ${image}.`) ?? [];
  const check = platform === 'cluster' ? 'kubectl apply --dry-run=server -f <file>' : 'docker compose config --quiet';
  return [
    `Update ${target.name} from ${installed} to ${available}.`,
    '',
    ...list(
      waiting.files.length === 1 ? 'File' : 'Files',
      waiting.files.map(({ path }) => path),
    ),
    ...list('What has to change', [...images, ...asks]),
    ...list('End of the log of the failed installation', log),
    ...list('Release notes', [...(waiting.notes?.text ?? []), ...(waiting.notes?.link ? [waiting.notes.link] : [])]),
    ...list('Rules', [
      'Change only these files, and nothing else in them.',
      git ? 'Do not apply anything. Open a pull request.' : 'Do not start or stop containers.',
      `Check the result with: ${check}`,
      'List everything that was not tested.',
    ]),
  ]
    .join('\n')
    .trim();
};
