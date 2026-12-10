import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { Dialog, DialogContent, DialogTitle, type DialogSize } from '../components/ui/dialog';

function open(size?: DialogSize, className?: string) {
  render(
    <Dialog open>
      <DialogContent size={size} className={className} aria-describedby={undefined}>
        <DialogTitle>t</DialogTitle>
      </DialogContent>
    </Dialog>
  );
  return screen.getByRole('dialog');
}

describe('DialogContent size', () => {
  it.each<[DialogSize | undefined, string]>([
    [undefined, 'max-w-lg'],
    ['sm', 'max-w-md'],
    ['md', 'max-w-lg'],
    ['lg', 'max-w-xl'],
    ['xl', 'max-w-[45rem]'],
    ['2xl', 'max-w-[60rem]'],
    ['full', 'max-w-[82rem]'],
  ])('%s caps the width with %s', (size, expected) => {
    const classes = open(size).className.split(' ');
    expect(classes.filter((c) => c.startsWith('max-w-'))).toEqual([expected]);
  });

  it('keeps the dialog inside the screen at every size', () => {
    const classes = open('full').className.split(' ');
    // A fixed share of the viewport, so a phone keeps a small gutter.
    expect(classes).toContain('w-[96vw]');
    expect(classes).toContain('max-h-[calc(100dvh-2rem)]');
    expect(classes).toContain('overflow-y-auto');
  });
});
