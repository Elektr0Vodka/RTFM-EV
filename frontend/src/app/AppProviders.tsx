import type { ReactNode } from 'react';

import { DistanceUnitProvider } from '../contexts/DistanceUnitContext';
import { LocationPreviewProvider } from '../contexts/LocationPreviewContext';
import { PathHopWidthProvider } from '../contexts/PathHopWidthContext';
import { RichPayloadProvider } from '../contexts/RichPayloadContext';
import type { useAppShell } from '../hooks';

type AppProvidersProps = Pick<
  ReturnType<typeof useAppShell>,
  | 'distanceUnit'
  | 'setDistanceUnit'
  | 'renderRichPayloads'
  | 'setRenderRichPayloads'
  | 'showPathHopWidth'
  | 'setShowPathHopWidth'
  | 'showLocationPreview'
  | 'setShowLocationPreview'
> & { children: ReactNode };

/** The display choices of this browser, for every view. */
export function AppProviders({
  distanceUnit,
  setDistanceUnit,
  renderRichPayloads,
  setRenderRichPayloads,
  showPathHopWidth,
  setShowPathHopWidth,
  showLocationPreview,
  setShowLocationPreview,
  children,
}: AppProvidersProps) {
  return (
    <DistanceUnitProvider distanceUnit={distanceUnit} setDistanceUnit={setDistanceUnit}>
      <RichPayloadProvider
        renderRichPayloads={renderRichPayloads}
        setRenderRichPayloads={setRenderRichPayloads}
      >
        <PathHopWidthProvider
          showPathHopWidth={showPathHopWidth}
          setShowPathHopWidth={setShowPathHopWidth}
        >
          <LocationPreviewProvider
            showLocationPreview={showLocationPreview}
            setShowLocationPreview={setShowLocationPreview}
          >
            {children}
          </LocationPreviewProvider>
        </PathHopWidthProvider>
      </RichPayloadProvider>
    </DistanceUnitProvider>
  );
}
