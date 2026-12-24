import { vi } from 'vitest';

/** jsdom neither loads pictures nor draws: sheets are there at once, canvases stay empty. */
export function stubSheets(): void {
  HTMLImageElement.prototype.decode ??= () => Promise.resolve();
  vi.spyOn(HTMLImageElement.prototype, 'decode').mockResolvedValue();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
}
