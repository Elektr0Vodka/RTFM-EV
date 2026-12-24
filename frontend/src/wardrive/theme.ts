// The wardrive page wears the theme of the main app: this browser's own, else
// the shared one (the server puts that in the page), else the default. CRT
// effects, font scale, reading font and colourblind mode likewise, booted the
// way src/main.tsx does. A theme picked in another tab is followed too; one
// picked in another browser at the next load. Returns a function that stops
// following.
import {
  applyCvdMode,
  applyReadingFont,
  followAccessibilityFromOtherWindows,
  getSavedCvdMode,
  getSavedReadingFont,
} from '../utils/accessibility';
import { applyCrt } from '../utils/crt';
import { applyFontScale, getSavedFontScale } from '../utils/fontScale';
import { applyTheme, followSharedLook, getSavedTheme, initFollowOSListener } from '../utils/theme';

export function bootWardriveTheme(): () => void {
  applyTheme(getSavedTheme());
  applyCrt();
  initFollowOSListener();
  applyFontScale(getSavedFontScale());
  applyReadingFont(getSavedReadingFont());
  applyCvdMode(getSavedCvdMode());
  const stopAccessibility = followAccessibilityFromOtherWindows();
  const stopLook = followSharedLook();
  return () => {
    stopLook();
    stopAccessibility();
  };
}
