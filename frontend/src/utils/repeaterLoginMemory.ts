/**
 * Which repeaters this tab is logged in to, so their dashboards stay open after
 * a reload. Only public keys are kept, in sessionStorage: never a password. The
 * session on a repeater belongs to our radio's key, so the list is stored for
 * one radio identity and dropped when another one shows up.
 */
import { radioKey } from '../gateway/context';

const STORAGE_KEY = 'remoteterm-repeater-logins';
const MAX_REMEMBERED = 20;

interface Stored {
  radio: string;
  repeaters: string[];
}

let connectedRadio: string | null = null;
const listeners = new Set<() => void>();
const identityChangeListeners = new Set<() => void>();

function read(): Stored | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(radioKey(STORAGE_KEY)) ?? 'null');
    if (typeof parsed?.radio !== 'string' || !Array.isArray(parsed.repeaters)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function write(value: Stored | null): void {
  try {
    if (value) sessionStorage.setItem(radioKey(STORAGE_KEY), JSON.stringify(value));
    else sessionStorage.removeItem(radioKey(STORAGE_KEY));
  } catch {
    // Storage unavailable (private mode, quota): a reload shows the login form.
  }
}

/** Public key of the connected radio. An unknown (empty) key changes nothing. */
export function setConnectedRadioKey(key: string | null | undefined): void {
  if (!key || key === connectedRadio) return;
  const changed = connectedRadio !== null;
  connectedRadio = key;
  if (read()?.radio !== key) write(null);
  if (changed) identityChangeListeners.forEach((listener) => listener());
  listeners.forEach((listener) => listener());
}

export function getConnectedRadioKey(): string | null {
  return connectedRadio;
}

export function subscribeConnectedRadioKey(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Called when one known radio identity replaces another. */
export function onRadioIdentityChange(listener: () => void): void {
  identityChangeListeners.add(listener);
}

export function isRepeaterLoginRemembered(repeaterKey: string): boolean {
  const stored = read();
  return (
    stored !== null && stored.radio === connectedRadio && stored.repeaters.includes(repeaterKey)
  );
}

export function rememberRepeaterLogin(repeaterKey: string): void {
  if (!connectedRadio) return;
  const stored = read();
  const others = stored?.radio === connectedRadio ? stored.repeaters : [];
  write({
    radio: connectedRadio,
    repeaters: [...others.filter((key) => key !== repeaterKey), repeaterKey].slice(-MAX_REMEMBERED),
  });
}

export function forgetRepeaterLogin(repeaterKey: string): void {
  const stored = read();
  if (!stored?.repeaters.includes(repeaterKey)) return;
  write({ ...stored, repeaters: stored.repeaters.filter((key) => key !== repeaterKey) });
}

export function resetConnectedRadioKeyForTests(): void {
  connectedRadio = null;
}
