import { describe, it, expect } from 'vitest';
import { buildQuoteFragment, buildReplyText } from '../utils/replyText';

describe('buildQuoteFragment', () => {
  it('quotes the first 10 characters and marks the cut with "..."', () => {
    expect(buildQuoteFragment('instellingen - standaard')).toBe('instelling...');
  });

  it('quotes a short message whole, without "..."', () => {
    expect(buildQuoteFragment('Test')).toBe('Test');
    expect(buildQuoteFragment('exactly10!')).toBe('exactly10!');
  });

  it('trims trailing spaces and punctuation before the ellipsis', () => {
    expect(buildQuoteFragment('Hallo, dit is lang')).toBe('Hallo, dit...');
    expect(buildQuoteFragment('Yes, sure,  more')).toBe('Yes, sure...');
    expect(buildQuoteFragment('ok.')).toBe('ok');
  });

  it('never splits a UTF-8 character: emoji count as one', () => {
    const got = buildQuoteFragment('😀😀😀😀😀😀😀😀😀😀😀');
    expect(got).toBe('😀😀😀😀😀😀😀😀😀😀...');
    const bytes = new TextEncoder().encode(got!);
    expect(new TextDecoder('utf-8', { fatal: true }).decode(bytes)).toBe(got);
    expect(buildQuoteFragment('Привет, как дела?')).toBe('Привет, ка...');
  });

  it('skips leading mentions and quote lines, collapses whitespace', () => {
    expect(buildQuoteFragment('@[512 A] goede avond')).toBe('goede avon...');
    expect(buildQuoteFragment('@[Bob] >hi...\nmulti\n\nline text')).toBe('multi line...');
  });

  it('is null when nothing is left to quote', () => {
    expect(buildQuoteFragment('...')).toBeNull();
    expect(buildQuoteFragment('@[Bob] ')).toBeNull();
  });
});

describe('buildReplyText', () => {
  it('builds the MCO exact-quote form', () => {
    expect(buildReplyText('Bob', 'instellingen - standaard')).toBe('@[Bob] >instelling...\n');
  });

  it('sends only the mention when quoting is off or nothing is left', () => {
    expect(buildReplyText('Bob', 'instellingen', false)).toBe('@[Bob] ');
    expect(buildReplyText('Bob', '...')).toBe('@[Bob] ');
  });
});
