/**
 * The phone drawer's top row keeps nothing tappable where the menu button was
 * (upstream #366): brand on the left, close on the right.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { PhoneDrawerHead } from '../components/shell/PhoneDrawerHead';

describe('PhoneDrawerHead', () => {
  it('shows the brand as text and one close button, last in the row', () => {
    const onClose = vi.fn();
    const { container } = render(<PhoneDrawerHead brandName="My Mesh" onClose={onClose} />);

    expect(screen.getByText('My Mesh').closest('button')).toBeNull();
    const buttons = container.querySelectorAll('button');
    expect(buttons).toHaveLength(1);
    expect(container.firstElementChild?.lastElementChild).toBe(buttons[0]);
    expect(buttons[0]).toHaveAccessibleName('Close menu');
  });

  it('falls back to the app name and closes on tap', () => {
    const onClose = vi.fn();
    render(<PhoneDrawerHead onClose={onClose} />);

    expect(screen.getByText('RTFM-EV')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
