const and = new Intl.ListFormat('en-GB', { type: 'conjunction' });
export const listed = (names: string[]) => and.format(names);
