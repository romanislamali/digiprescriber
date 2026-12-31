import { expect, it } from 'vitest';
import { networkOf } from './identifier-hasher.js';

it.each([
  ['192.0.2.10', '192.0.2.10'],
  ['2001:db8:1:2:3:4:5:6', '2001:0db8:0001:0002'],
  ['2001:DB8:1:2::9', '2001:0db8:0001:0002'],
  ['2001:db8::1', '2001:0db8:0000:0000'],
  ['::1', '0000:0000:0000:0000'],
  [null, 'unknown'],
])('groups %s as %s', (ip, network) => {
  expect(networkOf(ip)).toBe(network);
});
