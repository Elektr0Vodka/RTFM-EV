import { type ClassValue, clsx } from 'clsx';
import { extendTailwindMerge } from 'tailwind-merge';

// The font-size tokens from index.css. Without them tailwind-merge reads
// `text-tiny` as a text colour and drops `text-muted-foreground` next to it.
const twMerge = extendTailwindMerge({
  extend: { theme: { text: ['micro', 'tiny', 'compact'] } },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
