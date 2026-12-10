const KEY = 'remoteterm-auto-focus-input';

export function getAutoFocusInputEnabled(): boolean {
  try {
    const raw = localStorage.getItem(KEY);
    return raw === null || raw !== 'false';
  } catch {
    return true;
  }
}

export function setAutoFocusInputEnabled(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.removeItem(KEY);
    } else {
      localStorage.setItem(KEY, 'false');
    }
  } catch {
    // localStorage may be unavailable
  }
}

/**
 * Returns true when auto-focus should fire: the setting is enabled
 * AND focusing won't summon an on-screen keyboard: the viewport is at least
 * the md: breakpoint wide and the main pointer is not a finger (a tablet is
 * wide enough but still has a touch keyboard).
 */
export function shouldAutoFocusInput(): boolean {
  if (!getAutoFocusInputEnabled() || window.innerWidth < 768) return false;
  return !window.matchMedia?.('(pointer: coarse)').matches;
}
