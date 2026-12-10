import { describe, expect, it } from 'vitest';
import { cn } from '@/lib/utils';

describe('cn with the font-size tokens', () => {
  it('keeps the text colour next to a token', () => {
    for (const token of ['text-micro', 'text-tiny', 'text-compact']) {
      expect(cn('text-muted-foreground', token)).toBe(`text-muted-foreground ${token}`);
      expect(cn(token, 'text-success')).toBe(`${token} text-success`);
    }
  });

  it('lets a token replace another font size', () => {
    expect(cn('text-sm', 'text-tiny')).toBe('text-tiny');
    expect(cn('text-micro', 'text-xs')).toBe('text-xs');
    expect(cn('h-9 px-3 text-sm', 'text-compact')).toBe('h-9 px-3 text-compact');
  });
});
