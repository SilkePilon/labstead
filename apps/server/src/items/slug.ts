const LONGEST = 60;

export const slugOf = (name: string, fallback: string) => {
  const plain = (text: string) =>
    text
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/['’]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, LONGEST)
      .replace(/^-+|-+$/g, '');
  return plain(name) || plain(fallback) || 'item';
};

export const createNumbers = () => {
  const next = new Map<string, number>();
  return (kind: string, slug: string, taken: (id: string) => boolean) => {
    if (!taken(slug)) return slug;
    const key = `${kind}/${slug}`;
    let number = next.get(key) ?? 2;
    while (taken(`${slug}-${number}`)) number++;
    next.set(key, number + 1);
    return `${slug}-${number}`;
  };
};
