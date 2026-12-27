// Keep first, also before the gateway bootstrap below: it must look at
// localStorage before any other module writes to it, and that bootstrap
// writes a marker key on the first load in multi-radio mode.
import './buddy/buddyTourBoot';
import './gateway/bootstrap';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { polyfillCountryFlagEmojis } from 'country-flag-emoji-polyfill';
import { App } from './App';
import { PageErrorBoundary } from './components/PageErrorBoundary';
import { TapTooltipLayer } from './components/TapTooltipLayer';
import { ConfirmProvider } from './components/ui/confirm-dialog';
import './index.css';
import './app-layers.css';
import './accessibility.css';
import {
  getSavedTheme,
  applyTheme,
  followSharedLook,
  initFollowOSListener,
  resetThemeFromAddress,
} from './utils/theme';
import { applyCrt } from './utils/crt';
import { applyFontScale, getSavedFontScale } from './utils/fontScale';
import {
  applyCvdMode,
  applyReadingFont,
  followAccessibilityFromOtherWindows,
  getSavedCvdMode,
  getSavedReadingFont,
} from './utils/accessibility';
import { followRoleTokens } from './utils/roleTokens';
import { PushSubscriptionProvider } from './contexts/PushSubscriptionContext';
import { I18nProvider } from './i18n';
import { setCountryFlagFontActive } from './utils/countryFlagFont';
import { loadTileProxyConfig } from './map/engine/tileProxy';
import { getPopoutMode, isFinderPopout } from './popout/popoutMode';
import { applyPopoutSkin, getSavedPopoutSkin } from './popout/popoutSkin';
import { announceMainPresence } from './popout/mainPresence';
import { getGatewayContext } from './gateway/context';
import { GatewayApp } from './gateway/GatewayApp';
import { WinterLayer } from './winter/WinterLayer';
import { SharedSettingsHost } from './components/SharedSettingsHost';
import { ThemeEditorHost } from './components/themeEditor/ThemeEditorHost';
import { ThemeTrialBar } from './components/themeEditor/ThemeTrialBar';

// Inject the bundled Twemoji flag font on browsers that support color emoji but
// not regional-indicator flags (Windows/Chromium). No-op on macOS/Linux/Firefox.
// Served locally from public/fonts, so it stays offline with no CDN dependency.
setCountryFlagFontActive(
  polyfillCountryFlagEmojis('Twemoji Country Flags', './fonts/TwemojiCountryFlags.woff2')
);

// The way out of a theme that cannot be read.
resetThemeFromAddress();
// Apply saved theme before first render
applyTheme(getSavedTheme());
// Stamp CRT phosphor/effect attributes (idempotent; applyTheme also does this).
applyCrt();
// Re-apply when the OS color-scheme preference changes, on a theme that follows it.
initFollowOSListener();
// Repaint when the shared look changes on the server or in another tab.
followSharedLook();
applyFontScale(getSavedFontScale());
// Colourblind mode and reading font sit on top of any theme (and popup skin).
applyReadingFont(getSavedReadingFont());
applyCvdMode(getSavedCvdMode());
followAccessibilityFromOtherWindows();
// Role colours for CSS marks (MCEU avatar rings), before any popup skin is painted.
followRoleTokens();
// Multi-radio mode: the gateway serves this same build at /gateway/ as the
// radios page. No radio API exists there, so the app itself is not started.
const onRadiosPage = getGatewayContext()?.page === 'radios';
if (onRadiosPage) {
  // Nothing radio-specific to start.
} else if (isFinderPopout()) {
  // Channel Finder window: not a main tab (no sound or notifications here), no chat skin.
} else if (getPopoutMode() !== null) {
  // Chat popup: paint its own skin over the saved theme before first render.
  applyPopoutSkin(getSavedPopoutSkin());
} else {
  // Lets an open chat popup know a main tab is handling sound and notifications.
  announceMainPresence();
}
if (!onRadiosPage) {
  // Learn early whether map tiles go through the backend tile cache, so the first
  // map mount already routes them (MapLibre reads it per request).
  void loadTileProxyConfig();
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <I18nProvider>
      {/* useConfirm() needs this above every caller, popup windows included. */}
      <ConfirmProvider>
        {!onRadiosPage && getPopoutMode() === null && !isFinderPopout() && (
          <>
            <ThemeEditorHost />
            <ThemeTrialBar />
          </>
        )}
        {/* For what loads outside a page (dialogs, popups); pages have their own. */}
        <PageErrorBoundary resetKey="app">
          {onRadiosPage ? (
            <GatewayApp />
          ) : (
            <PushSubscriptionProvider>
              <App />
            </PushSubscriptionProvider>
          )}
        </PageErrorBoundary>
      </ConfirmProvider>
      {/* Tap tooltips for touch screens: on the radios page as well. */}
      <TapTooltipLayer />
      {/* Snow and the snowman: the main window only, not the popups or the radios page. */}
      {!onRadiosPage && getPopoutMode() === null && !isFinderPopout() && (
        <>
          <WinterLayer />
          <SharedSettingsHost />
        </>
      )}
    </I18nProvider>
  </StrictMode>
);

// Register service worker for Web Push (requires secure context)
if (!onRadiosPage && 'serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register('./sw.js').catch((err) => {
    console.warn('Service worker registration failed:', err);
  });
}
