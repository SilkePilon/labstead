const host = /^(?:\*\.)?([a-z\d-]+)(?:\.[a-z\d-]+)+$/i;

const LONG = 20;
const known = / is (?:down|public)$/;

export const briefTitle = (title: string, name: string | undefined, app: string | undefined) => {
  const found = name && title.includes(name) ? host.exec(name) : null;
  const short = found ? title.replace(name!, () => app ?? found[1]!) : title;
  return short.length > LONG ? short.replace(known, '') : short;
};

const marks = /^(?:\[[^\]]*\]\s*|[\w.]+(?:::[\w.]+)*:\s+)+/;
const place = /:?\s+(?:\/|[a-z]:\\|https?:\/\/)\S+$/i;
export const briefError = (text: string) => {
  const short = text.replace(marks, '').replace(place, '').trim();
  return short.length > 8 ? short.charAt(0).toUpperCase() + short.slice(1) : text;
};
