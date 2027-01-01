import { describe, expect, it } from 'vitest';

import { looksForSpaceAtEnd } from '../components/spamGuard/spamGuardText';

describe('looksForSpaceAtEnd', () => {
  // What OpenHop does to the text before its rules see it.
  const onNode = (text: string) => text.trimEnd();

  it.each([
    ['\\s{2,}$', 'HNY  '],
    [' {2,}$', 'HNY  '],
    [' $', 'HNY '],
    ['\\s+$', 'HNY\n'],
    ['\\n$', 'HNY\n'],
    ['\\s{2,}?$', 'HNY  '],
    ['[\\s ]{3}$', 'HNY   '],
    ['(HNY\\s{2,}$)', 'HNY  '],
    ['\\\\\\s+$', 'a\\ '],
  ])('%s is found in chat and never on the node', (pattern, text) => {
    expect(new RegExp(pattern).test(text)).toBe(true);
    expect(new RegExp(pattern).test(onNode(text))).toBe(false);
    expect(looksForSpaceAtEnd(pattern)).toBe(true);
  });

  it.each([
    ['^\\S{3,8}$', 'hello'],
    ['HNY\\s*$', 'HNY'],
    ['HNY\\s{0,4}$', 'HNY'],
    ['HNY\\s?$', 'HNY'],
    ['\\s{2,}', 'a  b'],
    ['\\s{2,}\\$', 'costs  $'],
    ['\\\\s$', 'a\\s'],
    ['free radios$', 'free radios'],
  ])('%s can still be found on the node', (pattern, text) => {
    expect(new RegExp(pattern).test(onNode(text))).toBe(true);
    expect(looksForSpaceAtEnd(pattern)).toBe(false);
  });

  it('notices one that is only a part of the pattern', () => {
    expect(looksForSpaceAtEnd('\\s{2,}$|free radios')).toBe(true);
  });
});
