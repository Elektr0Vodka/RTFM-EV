import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../components/ui/button';
import { ToggleChip } from '../components/ui/toggle-chip';

describe('Button sizes', () => {
  it('inline link keeps the surrounding font size and has no height', () => {
    render(
      <Button variant="link" size="inline">
        Open
      </Button>
    );
    const cls = screen.getByRole('button', { name: 'Open' }).className;
    expect(cls).toContain('text-primary');
    expect(cls).toContain('h-auto');
    expect(cls).not.toMatch(/\btext-(xs|sm)\b/);
    expect(cls).not.toContain('font-medium');
  });

  it('2xs is 24px with 12px text; a className colour wins over the variant', () => {
    render(
      <Button variant="outline" size="2xs" className="border-border bg-transparent">
        Save
      </Button>
    );
    const cls = screen.getByRole('button', { name: 'Save' }).className;
    expect(cls).toContain('h-6');
    expect(cls).toContain('text-xs');
    expect(cls).toContain('border-border');
    expect(cls).not.toContain('border-input');
    expect(cls).not.toContain('bg-background');
  });

  it('icon-xs is a 20px square', () => {
    render(<Button variant="ghost" size="icon-xs" aria-label="Close" />);
    const cls = screen.getByRole('button', { name: 'Close' }).className;
    expect(cls).toContain('h-5');
    expect(cls).toContain('w-5');
  });

  it('default size still carries text-sm font-medium', () => {
    render(<Button>Go</Button>);
    const cls = screen.getByRole('button', { name: 'Go' }).className;
    expect(cls).toContain('text-sm');
    expect(cls).toContain('font-medium');
  });
});

describe('ToggleChip', () => {
  it('exposes its state with aria-pressed and keeps the caller onClick', () => {
    const onClick = vi.fn();
    const { rerender } = render(
      <ToggleChip pressed={false} onClick={onClick}>
        24h
      </ToggleChip>
    );
    const chip = screen.getByRole('button', { name: '24h' });
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    expect(chip.getAttribute('type')).toBe('button');
    fireEvent.click(chip);
    expect(onClick).toHaveBeenCalledTimes(1);
    rerender(
      <ToggleChip pressed onClick={onClick}>
        24h
      </ToggleChip>
    );
    expect(chip.getAttribute('aria-pressed')).toBe('true');
    expect(chip.className).toContain('bg-primary');
  });

  it('keeps the same width on and off: border in both states, no bold', () => {
    const { rerender } = render(<ToggleChip pressed={false}>5 min</ToggleChip>);
    const chip = screen.getByRole('button', { name: '5 min' });
    const off = chip.className;
    rerender(<ToggleChip pressed>5 min</ToggleChip>);
    const on = chip.className;
    for (const cls of [off, on]) {
      expect(cls).toMatch(/\bborder\b/);
      expect(cls).not.toMatch(/\bfont-(medium|semibold|bold)\b/);
    }
  });
});
