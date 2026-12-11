import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { getMapPref, setMapPref, type MapPrefName } from './mapPrefs';

const NO_OVERRIDE = Symbol('no-override');

/** useState that survives a reload: a per-browser map preference kept in the
 *  map's preference store (mapPrefs) under `name`. Missing or invalid stored
 *  values yield `fallback`, the default. `override` (a map link's value) wins
 *  for this load only: it is not saved until the value changes. */
export function usePersistedMapSetting<T>(
  name: MapPrefName,
  fallback: T,
  isValid: (v: unknown) => v is T,
  override?: T
): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() =>
    override !== undefined ? override : getMapPref(name, fallback, isValid)
  );
  const holdRef = useRef<T | typeof NO_OVERRIDE>(override !== undefined ? override : NO_OVERRIDE);
  useEffect(() => {
    if (holdRef.current !== NO_OVERRIDE) {
      if (Object.is(holdRef.current, value)) return;
      holdRef.current = NO_OVERRIDE;
    }
    setMapPref(name, value);
  }, [name, value]);
  return [value, setValue];
}

export const isBool = (v: unknown): v is boolean => typeof v === 'boolean';

export const isNumberIn =
  (min: number, max: number) =>
  (v: unknown): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;

export const isOneOf =
  <T extends string | number>(options: readonly T[]) =>
  (v: unknown): v is T =>
    (options as readonly unknown[]).includes(v);
