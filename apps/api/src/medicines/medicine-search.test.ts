import { expect, it } from 'vitest';
import { searchWords } from './medicine-search.js';

it.each([
  ['Napa 500', ['napa', '500']],
  ['  NAPA-৫০০mg ', ['napa', '500mg']],
  ['.5 ml', ['.5', 'ml']],
  ['a%b_c', ['a', 'b', 'c']],
  ['n', []],
  ['নাপা', []],
  ['', []],
])('splits %j', (query, words) => {
  expect(searchWords(query)).toEqual(words);
});
