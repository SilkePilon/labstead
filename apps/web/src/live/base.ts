let base = '';
export const setBase = (next: string) => void (base = next);
export const at = (path: string) => base + path;
