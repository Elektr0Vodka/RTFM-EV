import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Toaster, toast } from '../components/ui/sonner';

// sonner's own CSS is outside any cascade layer, so a plain Tailwind utility
// loses to it and the toast stays black in every theme. jsdom cannot show the
// colours, so these tests hold what makes the theme tokens apply.
describe('toast theming', () => {
  afterEach(() => {
    act(() => {
      toast.dismiss();
    });
  });

  it('points sonner colour variables at the theme tokens', async () => {
    render(<Toaster />);
    act(() => {
      toast('Saved');
    });

    const toaster = (await screen.findByText('Saved')).closest<HTMLElement>(
      '[data-sonner-toaster]'
    );
    expect(toaster?.style.getPropertyValue('--normal-bg')).toBe('hsl(var(--card))');
    expect(toaster?.style.getPropertyValue('--normal-text')).toBe('hsl(var(--foreground))');
    expect(toaster?.style.getPropertyValue('--normal-border')).toBe('hsl(var(--border))');
  });

  it('puts important utilities on the parts sonner colours without a variable', async () => {
    render(<Toaster />);
    act(() => {
      toast.success('Sent', {
        description: 'To the channel',
        action: { label: 'Open', onClick: () => {} },
        cancel: { label: 'Later', onClick: () => {} },
      });
    });

    const description = await screen.findByText('To the channel');
    expect(description.className).toContain('text-muted-foreground!');
    // Error toasts keep their own description colour.
    expect(description.className).toContain(':not([data-type=error])');
    expect(screen.getByText('Open').className).toContain('bg-primary!');
    expect(screen.getByText('Open').className).toContain('text-primary-foreground!');
    expect(screen.getByText('Later').className).toContain('bg-muted!');
    expect(screen.getByText('Later').className).toContain('text-muted-foreground!');
  });
});
