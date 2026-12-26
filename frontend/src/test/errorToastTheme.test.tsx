import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { Toaster, toast } from '../components/ui/sonner';

describe('error toast theming', () => {
  afterEach(() => {
    act(() => {
      toast.dismiss();
    });
  });

  // sonner's own CSS is outside any cascade layer, so a utility without `!` loses
  // to it and the toast stays black in every theme. jsdom cannot show the colours,
  // so this holds the classes that make the theme tokens apply.
  it('puts the toast-error tokens on the toast as important utilities', async () => {
    render(<Toaster />);
    act(() => {
      toast.error('Send failed');
    });

    const item = (await screen.findByText('Send failed')).closest('[data-sonner-toast]');
    const classes = item?.className.split(' ') ?? [];
    expect(classes).toEqual(
      expect.arrayContaining([
        'group-[.toaster]:bg-toast-error!',
        'group-[.toaster]:text-toast-error-foreground!',
        'group-[.toaster]:border-toast-error-border!',
        '**:data-description:text-toast-error-foreground!',
      ])
    );
  });

  // `shadow-lg!` beats the box-shadow that was sonner's only focus mark, and sonner
  // sets `outline: 0`. jsdom cannot show it, so this holds the classes.
  it('draws a focus ring in the theme ring colour on a focused toast', async () => {
    render(<Toaster />);
    act(() => {
      toast('Saved');
    });

    const item = (await screen.findByText('Saved')).closest('[data-sonner-toast]');
    expect(item?.className.split(' ')).toEqual(
      expect.arrayContaining([
        'focus-visible:outline-2!',
        'focus-visible:outline-solid!',
        'focus-visible:outline-ring!',
      ])
    );
  });
});
