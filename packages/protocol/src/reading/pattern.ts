const masks: [RegExp, string][] = [
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '#'],
  [/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '#'],
  [/\[?\b(?:[0-9a-f]{0,4}:){3,7}[0-9a-f]{0,4}\b\]?/gi, '#'],
  [/\b(?=[a-z]*\d)[0-9a-f]{7,}\b/gi, '#'],
  [/\b(?=\w*\d)(?=\w*[a-z])\w{20,}\b/gi, '#'],
  [/\?[^\s"']+/g, '?#'],
  [/\d+(?:[.:,]\d+)*/g, '#'],
  [/(#[\s.,:/_-]*){2,}/g, '# '],
  [/\s+/g, ' '],
];
export const maskOf = (text: string) =>
  masks
    .reduce((now, [from, to]) => now.replace(from, to), text.slice(0, 400))
    .trim()
    .toLowerCase();
