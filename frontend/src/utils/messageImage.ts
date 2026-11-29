import type { MessageImage } from '../types';

/**
 * `<img>` source of a decoded MCOimg picture, or null when it did not decode.
 * An SVG inside an `<img>` cannot run script or load anything.
 */
export function messageImageSrc(image: MessageImage): string | null {
  if (!image.ok) return null;
  if (image.svg_base64) return `data:image/svg+xml;base64,${image.svg_base64}`;
  return image.png_base64 ? `data:image/png;base64,${image.png_base64}` : null;
}
