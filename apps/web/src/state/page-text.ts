import type { Board, Placed, Size } from './boards';

const sizes: Record<Size, string> = { '1x1': ' small', '2x1': '', '2x2': ' large' };
const plain = /^[\w ./&()-]+$/;
const reserved = /^(true|false|yes|no|on|off|null|~|[\d.+-]+)$/i;
const quoted = (text: string) =>
  plain.test(text) && !reserved.test(text) && text.trim() === text ? text : JSON.stringify(text);

const short = ({ kind, source, style, size, title }: Placed) =>
  `${kind}${source ? `:${source}` : ''}${style ? `#${style}` : ''}${sizes[size]}${title ? ` "${title}"` : ''}`;
function lines(widget: Placed): string[] {
  const { kind, source, style, size, title, warn, options } = widget;
  if (warn === undefined && !options) {
    const text = short(widget);
    return [`- ${title || /[#:]/.test(text) ? `'${text.replaceAll("'", "''")}'` : text}`];
  }
  const facts: [string, string | number | undefined][] = [
    ['widget', quoted(kind)],
    ['source', source && quoted(source)],
    ['style', style && quoted(style)],
    ['size', sizes[size].trim() || undefined],
    ['title', title && quoted(title)],
    ['warn', warn],
    ['options', options && JSON.stringify(options)],
  ];
  return facts
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value], i) => `${i ? ' ' : '-'} ${key}: ${value}`);
}
export const pageText = ({ id, name, icon, widgets }: Board) =>
  [
    'pages:',
    `  ${quoted(id)}:`,
    `    name: ${quoted(name)}`,
    ...(icon ? [`    icon: ${icon}`] : []),
    ...(widgets.length
      ? ['    widgets:', ...widgets.flatMap((widget) => lines(widget)).map((line) => `      ${line}`)]
      : ['    widgets: []']),
    '',
  ].join('\n');
