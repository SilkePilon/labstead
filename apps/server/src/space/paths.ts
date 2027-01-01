export const partsOf = (path: string) => path.split('/').filter(Boolean);
export const isWithin = (path: string, folder: string) =>
  folder === '/' ? path.startsWith('/') : path === folder || path.startsWith(`${folder}/`);
export const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const folderOf = (path: string) => path.slice(0, Math.max(1, path.lastIndexOf('/')));
export const moved = (path: string, from: string, to: string) => {
  const rest = from === '/' ? path : path.slice(from.length);
  return to === '/' ? rest || '/' : `${to}${rest === '/' ? '' : rest}`;
};

const downloads =
  /(^|\/)(downloads?|torrents?|usenet|nzb|nzbget|sabnzbd|qbittorrent|transmission|deluge|complete|incomplete|seed|seeding)(\/|$)/i;
export const isDownload = (path: string) => downloads.test(folderOf(path));

const personal =
  /\.(jpe?g|png|gif|heic|heif|webp|tiff?|bmp|raw|cr2|cr3|nef|arw|dng|orf|rw2|psd|pdf|docx?|xlsx?|pptx?|od[tsp]|pages|numbers|key|rtf|txt|md|csv|epub|eml|mbox|kdbx|sqlite3?|db)$/i;
export const isPersonal = (path: string) => personal.test(path);

export const plainName = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/\.(mkv|mp4|avi|m4v|ts|iso|mp3|flac)$/, '')
    .replace(/[[({](19|20)\d\d[\])}].*$/, '')
    .replace(/[[{].*?[\]}]/g, '')
    .replace(/\p{M}/gu, '')
    .replace(/&/g, 'and')
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .replace(/^(the|a)(?=.{3})/, '');
