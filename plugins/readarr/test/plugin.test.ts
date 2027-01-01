import { testArr } from '../../_arr/test/suite.ts';

testArr({
  plugin: 'readarr',
  api: '/api/v1',
  version: '0.4.18.2805',
  list: '/author',
  folder: 'books',
  stuck: {
    id: 'blackhole_cory doctorow - the bezzle (2024) epub_639343834094777917',
    name: 'The Bezzle',
    search: 'BookSearch',
    ids: 'bookIds',
  },
  skip: { path: '/book/monitor', ids: 'bookIds' },
  played: 'Cory Doctorow',
});
