import { afterEach, describe, expect, it, vi } from 'vitest';

import { shouldAutoFocusInput } from '../utils/autoFocusInput';

const pointer = (coarse: boolean) =>
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({ matches: coarse && query === '(pointer: coarse)' }))
  );

describe('composer auto-focus', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('focuses on a wide screen with a mouse', () => {
    pointer(false);
    expect(shouldAutoFocusInput()).toBe(true);
  });

  it('leaves a wide touch screen alone, so no keyboard pops up', () => {
    pointer(true);
    expect(shouldAutoFocusInput()).toBe(false);
  });
});
