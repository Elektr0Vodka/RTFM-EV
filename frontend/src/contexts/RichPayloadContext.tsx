import { createContext, useContext, useMemo, type ReactNode } from 'react';

interface RichPayloadContextValue {
  renderRichPayloads: boolean;
  setRenderRichPayloads: (enabled: boolean) => void;
}

const noop = () => {};

const RichPayloadContext = createContext<RichPayloadContextValue>({
  renderRichPayloads: false,
  setRenderRichPayloads: noop,
});

export function RichPayloadProvider({
  renderRichPayloads,
  setRenderRichPayloads,
  children,
}: RichPayloadContextValue & { children: ReactNode }) {
  // One value per setting: an inline object would redraw every consumer on each App render.
  const value = useMemo(
    () => ({ renderRichPayloads, setRenderRichPayloads }),
    [renderRichPayloads, setRenderRichPayloads]
  );
  return <RichPayloadContext.Provider value={value}>{children}</RichPayloadContext.Provider>;
}

export function useRichPayloads() {
  return useContext(RichPayloadContext);
}
