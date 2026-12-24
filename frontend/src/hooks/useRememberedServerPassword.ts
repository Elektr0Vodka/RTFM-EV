import { useCallback, useEffect, useMemo, useState } from 'react';

type ServerLoginKind = 'repeater' | 'room' | 'sensor';

type StoredPassword = {
  password: string;
};

const STORAGE_KEY_PREFIX = 'remoteterm-server-password';
const inMemoryPasswords = new Map<string, StoredPassword>();

function getStorageKey(kind: ServerLoginKind, publicKey: string): string {
  return `${STORAGE_KEY_PREFIX}:${kind}:${publicKey}`;
}

function loadStoredPassword(kind: ServerLoginKind, publicKey: string): StoredPassword | null {
  try {
    const raw = localStorage.getItem(getStorageKey(kind, publicKey));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPassword>;
    if (typeof parsed.password !== 'string' || parsed.password.length === 0) {
      return null;
    }
    return { password: parsed.password };
  } catch {
    return null;
  }
}

/** The password this browser remembered for a server, or '' when none. */
export function getRememberedServerPassword(kind: ServerLoginKind, publicKey: string): string {
  const stored =
    loadStoredPassword(kind, publicKey) ?? inMemoryPasswords.get(getStorageKey(kind, publicKey));
  return stored?.password ?? '';
}

export function resetRememberedServerPasswordsForTests() {
  inMemoryPasswords.clear();
}

export function useRememberedServerPassword(kind: ServerLoginKind, publicKey: string) {
  const storageKey = useMemo(() => getStorageKey(kind, publicKey), [kind, publicKey]);
  const [password, setPassword] = useState('');
  const [rememberPassword, setRememberPassword] = useState(false);
  // Mirrors what was loaded from storage. Unlike `password` it never changes as
  // the user types, so callers can key one-shot effects (auto-login) off it.
  const [storedPassword, setStoredPassword] = useState('');

  useEffect(() => {
    const stored = loadStoredPassword(kind, publicKey);
    if (stored) {
      setPassword(stored.password);
      setStoredPassword(stored.password);
      setRememberPassword(true);
      return;
    }

    const inMemoryStored = inMemoryPasswords.get(storageKey);
    if (inMemoryStored) {
      setPassword(inMemoryStored.password);
      setStoredPassword(inMemoryStored.password);
      setRememberPassword(false);
      return;
    }

    setPassword('');
    setStoredPassword('');
    setRememberPassword(false);
  }, [kind, publicKey, storageKey]);

  const persistAfterLogin = useCallback(
    (submittedPassword: string) => {
      // Stored exactly as sent: leading or trailing spaces are part of the password.
      if (!submittedPassword.trim()) {
        return;
      }

      inMemoryPasswords.set(storageKey, { password: submittedPassword });

      if (!rememberPassword) {
        try {
          localStorage.removeItem(storageKey);
        } catch {
          // localStorage may be unavailable
        }
      } else {
        try {
          localStorage.setItem(storageKey, JSON.stringify({ password: submittedPassword }));
        } catch {
          // localStorage may be unavailable
        }
      }

      setPassword(submittedPassword);
    },
    [rememberPassword, storageKey]
  );

  return {
    password,
    storedPassword,
    setPassword,
    rememberPassword,
    setRememberPassword,
    persistAfterLogin,
  };
}
