import { many, timeOf } from '../_arr/api.ts';
import { defineArr } from '../_arr/define.ts';

export default defineArr({
  id: 'readarr',
  name: 'Readarr',
  what: 'Authors, missing books and downloads',
  popular: 57,
  about: 'Shows the queue, missing and upcoming books, the size of every author and problems, and searches again.',
  api: '/api/v1',
  images: [
    'lscr.io/linuxserver/readarr',
    'linuxserver/readarr',
    'ghcr.io/linuxserver/readarr',
    'ghcr.io/hotio/readarr',
    'ghcr.io/home-operations/readarr',
    'ghcr.io/binhex/arch-readarr',
    'binhex/arch-readarr',
    'ghcr.io/faustvii/readarr',
  ],
  charts: ['readarr'],
  port: 8787,
  env: 'READARR',
  docs: 'https://github.com/Readarr/Readarr',
  type: 'book',
  folder: { type: 'books', name: 'Books', one: 'author', more: 'authors' },
  holder: {
    key: 'author',
    id: 'authorId',
    ids: 'authorIds',
    list: '/author',
    unknown: 'UnknownAuthor',
    nameOf: ({ authorName }) => authorName,
    countsOf: ({ statistics }) => [Number(statistics?.bookCount ?? 0)],
    removeOne: true,
  },
  piece: {
    key: 'book',
    id: 'bookId',
    ids: 'bookIds',
    monitor: '/book/monitor',
    search: 'BookSearch',
    searchAll: 'MissingBookSearch',
    more: 'books',
    textOf: (book, author) => ({ name: book.title, note: author.authorName }),
    manyOf: (books) => many(books.length, 'book'),
    pageOf: ({ titleSlug }) => (titleSlug ? `/book/${titleSlug}` : '/wanted/missing'),
    dateOf: ({ releaseDate }) => timeOf(releaseDate),
    datesOf: ({ releaseDate }) => {
      const at = timeOf(releaseDate);
      return at ? [{ at, allDay: true }] : [];
    },
  },
  stats: (authors) => [
    { id: 'authors', name: 'Authors', value: authors.length, unit: 'authors', order: 1 },
    {
      id: 'books',
      name: 'Books',
      value: authors.reduce((sum, { counts: [books = 0] }) => sum + books, 0),
      unit: 'books',
      order: 2,
    },
  ],
  importOf: (file, [row]) => {
    const authorId = file.author?.id ?? row?.authorId;
    const bookId = file.book?.id ?? row?.bookId;
    if (!authorId || !bookId) return undefined;
    const { path, foreignEditionId, quality, indexerFlags = 0, disableReleaseSwitching = false } = file;
    return { path, authorId, bookId, foreignEditionId, quality, indexerFlags, disableReleaseSwitching };
  },
});
