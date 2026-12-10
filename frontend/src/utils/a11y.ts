import type { KeyboardEvent } from 'react';

/** Activate a clickable non-button element on Enter or Space, mirroring native button behavior. */
export function handleKeyboardActivate(e: KeyboardEvent) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    (e.currentTarget as HTMLElement).click();
  }
}

/**
 * Same for a clickable table row: keys pressed on a button or link inside the
 * row are left to that control.
 */
export function handleRowKeyboardActivate(e: KeyboardEvent) {
  if (e.target === e.currentTarget) handleKeyboardActivate(e);
}

/** The operating system's "reduce motion" setting. */
export function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
