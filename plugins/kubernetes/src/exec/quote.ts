export const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

export const assign = (env: Record<string, string> | undefined) =>
  Object.entries(env ?? {})
    .map(([name, value]) => `${name}=${quote(value)}; export ${name}; `)
    .join('');
