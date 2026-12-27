import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChartNetwork, List, Maximize2, Minimize2 } from 'lucide-react';
import type { Channel, Contact, RawPacket, RadioConfig } from '../types';
import { PacketVisualizer3D } from './PacketVisualizer3D';
import type { NodeRoutes } from './visualizer/NodeLinks';
import { RawPacketList } from './RawPacketList';
import { RawPacketInspectorDialog } from './RawPacketDetailModal';
import { PageHeader, PageShell } from './ui/page';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';
import { useIsSidebarDrawer } from '../map/controls/breakpoints';
import { getVisualizerSettings, saveVisualizerSettings } from '../utils/visualizerSettings';
import { useRawPackets } from '../stores/rawPacketStore';
import { useT } from '../i18n';

interface VisualizerViewProps {
  contacts: Contact[];
  channels: Channel[];
  config: RadioConfig | null;
  routes?: NodeRoutes;
}

export function VisualizerView({ contacts, channels, config, routes }: VisualizerViewProps) {
  const t = useT();
  const packets = useRawPackets();
  const phone = useIsSidebarDrawer();
  // Beside the graph the feed is a saved choice. On a phone it takes the graph's
  // place, so there it always starts closed.
  const [hidePacketFeed, setHidePacketFeed] = useState(
    () => getVisualizerSettings().hidePacketFeed
  );
  const [phoneFeed, setPhoneFeed] = useState(false);
  const feedOpen = phone ? phoneFeed : !hidePacketFeed;
  const [paneFullScreen, setPaneFullScreen] = useState(false);
  const [selectedPacket, setSelectedPacket] = useState<RawPacket | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  // Persist packet feed visibility to localStorage
  useEffect(() => {
    const current = getVisualizerSettings();
    if (current.hidePacketFeed !== hidePacketFeed) {
      saveVisualizerSettings({ ...current, hidePacketFeed });
    }
  }, [hidePacketFeed]);

  // Sync state when browser exits fullscreen (Escape, F11, etc.)
  useEffect(() => {
    const handler = () => {
      if (!document.fullscreenElement) setPaneFullScreen(false);
    };
    document.addEventListener('fullscreenchange', handler);
    return () => document.removeEventListener('fullscreenchange', handler);
  }, []);

  const toggleFullScreen = useCallback(() => {
    if (!document.fullscreenElement) {
      containerRef.current?.requestFullscreen();
      setPaneFullScreen(true);
    } else {
      document.exitFullscreen();
      // State synced via fullscreenchange handler
    }
  }, []);

  // In full screen only this page is on the screen, so another one opens after it.
  const routesOut = useMemo<NodeRoutes | undefined>(() => {
    if (!routes) return undefined;
    const leaving =
      <T,>(open: (what: T) => void) =>
      (what: T) => {
        if (document.fullscreenElement) void document.exitFullscreen();
        open(what);
      };
    return {
      onDetails: leaving(routes.onDetails),
      onLinkWalk: leaving(routes.onLinkWalk),
      onMap: leaving(routes.onMap),
      onChat: leaving(routes.onChat),
    };
  }, [routes]);

  return (
    <PageShell ref={containerRef} className="bg-background">
      <PageHeader
        icon={ChartNetwork}
        title={paneFullScreen ? t('visualizer_fullscreen_page_title') : t('nav_mesh_visualizer')}
        actions={
          <>
            <Button
              variant={feedOpen ? 'secondary' : 'outline'}
              size="xs"
              aria-pressed={feedOpen}
              onClick={() => (phone ? setPhoneFeed(!feedOpen) : setHidePacketFeed(feedOpen))}
              title={t('visualizer_controls_packet_feed_sidebar_title')}
            >
              <List className="mr-1.5 h-3.5 w-3.5" aria-hidden />
              {t('nav_packet_feed')}
            </Button>
            <button
              className="hidden md:inline-flex items-center justify-center rounded-md p-1.5 text-muted-foreground hover:text-foreground transition-colors"
              onClick={toggleFullScreen}
              title={
                paneFullScreen ? t('visualizer_exit_fullscreen') : t('visualizer_fullscreen_title')
              }
              aria-label={
                paneFullScreen ? t('visualizer_exit_fullscreen') : t('visualizer_enter_fullscreen')
              }
            >
              {paneFullScreen ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
            </button>
          </>
        }
      />
      {/* One graph for every screen. A second one, hidden by CSS, once ran along
          here and took most of the processor. The feed exists only while open. */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className={cn('min-w-0 flex-1', phone && feedOpen && 'hidden')}>
          <PacketVisualizer3D
            packets={packets}
            contacts={contacts}
            config={config}
            routes={routesOut}
          />
        </div>
        {feedOpen && (
          <div
            className={cn(
              'flex flex-col overflow-hidden',
              phone ? 'w-full' : 'w-[min(26rem,40%)] shrink-0 border-l border-border'
            )}
          >
            <div className="min-h-0 flex-1 overflow-hidden">
              <RawPacketList
                packets={packets}
                channels={channels}
                onPacketClick={setSelectedPacket}
              />
            </div>
          </div>
        )}
      </div>

      {/* While natively fullscreened, portal into the fullscreen element so the
          dialog stays visible; otherwise keep the default document.body target. */}
      <RawPacketInspectorDialog
        open={selectedPacket !== null}
        onOpenChange={(isOpen) => !isOpen && setSelectedPacket(null)}
        channels={channels}
        container={paneFullScreen ? containerRef.current : undefined}
        source={
          selectedPacket
            ? { kind: 'packet', packet: selectedPacket }
            : { kind: 'loading', message: t('visualizer_loading_packet_message') }
        }
        title={t('visualizer_packet_details_title')}
        description={t('visualizer_packet_details_description')}
      />
    </PageShell>
  );
}
