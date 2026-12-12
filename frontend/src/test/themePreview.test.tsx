import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { ThemePreview } from '../components/settings/local/ThemePreview';

const REFERENCE_BUTTON = { name: 'Canonical style reference' };

describe('ThemePreview', () => {
  it('shows the alert, message and sidebar samples of the selected theme', () => {
    render(<ThemePreview />);
    expect(screen.getByText(/Connected preview/)).toBeInTheDocument();
    expect(screen.getByText(/Warning preview/)).toBeInTheDocument();
    expect(screen.getByText(/Error preview/)).toBeInTheDocument();
    expect(screen.getByText('Hello, mesh!')).toBeInTheDocument();
    expect(screen.getByText(/Hi there!/)).toBeInTheDocument();
    expect(screen.getByText('Sidebar preview')).toBeInTheDocument();
    expect(screen.getByText('Packet Feed')).toBeInTheDocument();
    expect(screen.getByText('Mesh Ops')).toBeInTheDocument();
    expect(screen.getByText('@2')).toBeInTheDocument();
  });

  it('marks only the Packet Feed sidebar row as active', () => {
    render(<ThemePreview />);
    const rows = document.querySelectorAll('.sidebar-action-row');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveAttribute('data-active', 'true');
    expect(rows[1]).not.toHaveAttribute('data-active');
    expect(rows[2]).not.toHaveAttribute('data-active');
  });

  it('adds the given class name to its frame', () => {
    const { container } = render(<ThemePreview className="mt-6" />);
    expect(container.firstElementChild).toHaveClass('mt-6');
  });

  it('keeps the canonical style reference closed until asked', () => {
    render(<ThemePreview />);
    expect(screen.getByRole('button', REFERENCE_BUTTON)).toBeInTheDocument();
    expect(screen.queryByText('Text hierarchy')).not.toBeInTheDocument();
    expect(screen.queryByText('Inline alerts')).not.toBeInTheDocument();
  });

  it('opens and closes the style reference sections', () => {
    render(<ThemePreview />);
    const toggle = screen.getByRole('button', REFERENCE_BUTTON);
    fireEvent.click(toggle);
    for (const title of [
      'Text hierarchy',
      'Mono text',
      'Badges and tags',
      'Buttons',
      'Clickable text',
      'Inline alerts',
    ]) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    fireEvent.click(toggle);
    expect(screen.queryByText('Text hierarchy')).not.toBeInTheDocument();
  });

  it('reports the open state of the style reference with aria-expanded and aria-controls', () => {
    render(<ThemePreview />);
    const toggle = screen.getByRole('button', REFERENCE_BUTTON);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).not.toHaveAttribute('aria-controls');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const target = document.getElementById(toggle.getAttribute('aria-controls') as string);
    expect(target).toContainElement(screen.getByText('Text hierarchy'));
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  it('gives the icon-only sample buttons a name and lists the button variants', () => {
    render(<ThemePreview />);
    fireEvent.click(screen.getByRole('button', REFERENCE_BUTTON));
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
    for (const name of ['Default', 'Outline', 'Secondary', 'Destructive', 'Ghost']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('gives every button, including the clickable text samples, an accessible name', () => {
    render(<ThemePreview />);
    fireEvent.click(screen.getByRole('button', REFERENCE_BUTTON));
    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBeGreaterThan(10);
    for (const button of buttons) expect(button).toHaveAccessibleName();
    // The clickable text samples are keyboard reachable.
    expect(screen.getByRole('button', { name: /click to copy/ })).toHaveAttribute('tabindex', '0');
  });
});
