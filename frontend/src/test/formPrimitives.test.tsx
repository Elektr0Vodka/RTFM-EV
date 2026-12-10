import { createRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Select } from '../components/ui/select';
import { Switch } from '../components/ui/switch';
import { Textarea } from '../components/ui/textarea';

describe('Select', () => {
  it('is a native select that forwards props, ref and change events', () => {
    const ref = createRef<HTMLSelectElement>();
    const onChange = vi.fn((e: React.ChangeEvent<HTMLSelectElement>) => e.target.value);
    render(
      <Select
        ref={ref}
        id="band"
        name="band"
        aria-label="Band"
        data-testid="band-select"
        defaultValue="a"
        onChange={onChange}
      >
        <option value="a">A</option>
        <option value="b">B</option>
      </Select>
    );
    const select = screen.getByRole('combobox', { name: 'Band' });
    expect(select.tagName).toBe('SELECT');
    expect(ref.current).toBe(select);
    expect(select).toHaveAttribute('id', 'band');
    expect(select).toHaveAttribute('name', 'band');
    expect(select).toHaveAttribute('data-testid', 'band-select');
    fireEvent.change(select, { target: { value: 'b' } });
    expect(onChange).toHaveReturnedWith('b');
  });

  it('can be disabled and marked invalid', () => {
    render(<Select aria-label="Band" disabled aria-invalid />);
    const select = screen.getByRole('combobox');
    expect(select).toBeDisabled();
    expect(select).toHaveAttribute('aria-invalid', 'true');
  });

  it('lets className override the size classes', () => {
    render(<Select aria-label="Band" fieldSize="xs" className="h-7 w-auto" />);
    const select = screen.getByRole('combobox');
    expect(select).toHaveClass('h-7', 'w-auto', 'text-xs');
    expect(select).not.toHaveClass('h-8', 'w-full');
  });
});

describe('Textarea', () => {
  it('is a native textarea that forwards props, ref and change events', () => {
    const ref = createRef<HTMLTextAreaElement>();
    const onChange = vi.fn((e: React.ChangeEvent<HTMLTextAreaElement>) => e.target.value);
    render(
      <Textarea ref={ref} id="note" name="note" aria-label="Note" rows={3} onChange={onChange} />
    );
    const textarea = screen.getByRole('textbox', { name: 'Note' });
    expect(textarea.tagName).toBe('TEXTAREA');
    expect(ref.current).toBe(textarea);
    expect(textarea).toHaveAttribute('id', 'note');
    expect(textarea).toHaveAttribute('rows', '3');
    fireEvent.change(textarea, { target: { value: 'hello' } });
    expect(onChange).toHaveReturnedWith('hello');
  });

  it('can be disabled', () => {
    render(<Textarea aria-label="Note" disabled />);
    expect(screen.getByRole('textbox')).toBeDisabled();
  });
});

describe('Switch', () => {
  function Controlled({ disabled }: { disabled?: boolean }) {
    const [on, setOn] = useState(false);
    return (
      <>
        <label htmlFor="sw">Beacon</label>
        <Switch id="sw" checked={on} onCheckedChange={setOn} disabled={disabled} />
      </>
    );
  }

  it('has the switch role, takes its name from a label and forwards the ref', () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Switch ref={ref} checked aria-label="Beacon" data-testid="beacon" />);
    const control = screen.getByRole('switch', { name: 'Beacon' });
    expect(ref.current).toBe(control);
    expect(control).toHaveAttribute('aria-checked', 'true');
    expect(control).toHaveAttribute('type', 'button');
    expect(control).toHaveAttribute('data-testid', 'beacon');
  });

  it('toggles by clicking its label', async () => {
    render(<Controlled />);
    await userEvent.click(screen.getByText('Beacon'));
    expect(screen.getByRole('switch', { name: 'Beacon' })).toBeChecked();
  });

  it('toggles with Space and Enter', async () => {
    const user = userEvent.setup();
    render(<Controlled />);
    const control = screen.getByRole('switch');
    await user.tab();
    expect(control).toHaveFocus();
    await user.keyboard(' ');
    expect(control).toBeChecked();
    await user.keyboard('{Enter}');
    expect(control).not.toBeChecked();
  });

  it('does nothing when disabled', async () => {
    render(<Controlled disabled />);
    const control = screen.getByRole('switch');
    expect(control).toBeDisabled();
    await userEvent.click(control);
    expect(control).not.toBeChecked();
  });

  it('calls onClick and lets it cancel the change', async () => {
    const onCheckedChange = vi.fn();
    render(
      <Switch
        checked={false}
        aria-label="Beacon"
        onClick={(e) => e.preventDefault()}
        onCheckedChange={onCheckedChange}
      />
    );
    await userEvent.click(screen.getByRole('switch'));
    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});
