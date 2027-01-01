export const safeLink = (link: string | undefined) => (link && /^https?:\/\//i.test(link) ? link : undefined);
