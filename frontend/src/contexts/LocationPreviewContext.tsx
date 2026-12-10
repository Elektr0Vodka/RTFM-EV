import { createContext, useContext, useMemo, type ReactNode } from 'react';

interface LocationPreviewContextValue {
  showLocationPreview: boolean;
  setShowLocationPreview: (enabled: boolean) => void;
}

const noop = () => {};

const LocationPreviewContext = createContext<LocationPreviewContextValue>({
  showLocationPreview: false,
  setShowLocationPreview: noop,
});

export function LocationPreviewProvider({
  showLocationPreview,
  setShowLocationPreview,
  children,
}: LocationPreviewContextValue & { children: ReactNode }) {
  // One value per setting: an inline object would redraw every consumer on each App render.
  const value = useMemo(
    () => ({ showLocationPreview, setShowLocationPreview }),
    [showLocationPreview, setShowLocationPreview]
  );
  return (
    <LocationPreviewContext.Provider value={value}>{children}</LocationPreviewContext.Provider>
  );
}

export function useLocationPreview() {
  return useContext(LocationPreviewContext);
}
