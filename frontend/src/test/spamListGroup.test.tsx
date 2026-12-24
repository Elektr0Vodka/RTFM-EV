import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SpamListGroup } from '../components/spamGuard/SpamListGroup';
import { useShowMore } from '../components/spamGuard/useShowMore';
import { I18nProvider } from '../i18n/I18nProvider';

function Demo({
  id = 'demo',
  items = ['one', 'two', 'three', 'four', 'five'],
  step = 2,
  defaultCollapsed,
}: {
  id?: string;
  items?: string[];
  step?: number;
  defaultCollapsed?: boolean;
}) {
  const list = useShowMore(items, step);
  return (
    <SpamListGroup
      id={id}
      title="Fruit"
      count={items.length}
      defaultCollapsed={defaultCollapsed}
      actions={<button type="button">Clear</button>}
      remaining={list.remaining}
      onShowMore={list.showMore}
    >
      <ul>
        {list.shown.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </SpamListGroup>
  );
}

function renderDemo(props: Parameters<typeof Demo>[0] = {}) {
  return render(
    <I18nProvider>
      <Demo {...props} />
    </I18nProvider>
  );
}

const heading = () => screen.getByRole('button', { name: /Fruit/ });
const shown = () => screen.queryAllByRole('listitem').map((li) => li.textContent);

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('SpamListGroup', () => {
  it('is a heading button with the count, open by default', () => {
    renderDemo();
    expect(screen.getByRole('heading', { level: 3 })).toContainElement(heading());
    expect(heading()).toHaveAccessibleName('Fruit (5)');
    expect(heading()).toHaveAttribute('type', 'button');
    expect(heading()).toHaveAttribute('aria-expanded', 'true');
    expect(document.getElementById(heading().getAttribute('aria-controls')!)).toHaveTextContent(
      'one'
    );
  });

  it('collapses and opens from the keyboard', async () => {
    const user = userEvent.setup();
    renderDemo();
    await user.tab();
    expect(heading()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(heading()).toHaveAttribute('aria-expanded', 'false');
    expect(shown()).toEqual([]);
    await user.keyboard(' ');
    expect(heading()).toHaveAttribute('aria-expanded', 'true');
    expect(shown()).toEqual(['one', 'two']);
  });

  it('hides the heading actions and Show more while collapsed', async () => {
    const user = userEvent.setup();
    renderDemo();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
    await user.click(heading());
    expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Show more/ })).not.toBeInTheDocument();
  });

  it('remembers per group that it was collapsed', async () => {
    const user = userEvent.setup();
    const first = renderDemo();
    await user.click(heading());
    first.unmount();

    const again = renderDemo();
    expect(heading()).toHaveAttribute('aria-expanded', 'false');
    again.unmount();

    const other = renderDemo({ id: 'other' });
    expect(heading()).toHaveAttribute('aria-expanded', 'true');
    other.unmount();

    renderDemo();
    await user.click(heading());
    expect(heading()).toHaveAttribute('aria-expanded', 'true');
    expect(localStorage.getItem('rtfm-spam-group-demo')).toBeNull();
  });

  it('can start closed, and remembers that it was opened', async () => {
    const user = userEvent.setup();
    const first = renderDemo({ defaultCollapsed: true });
    expect(heading()).toHaveAttribute('aria-expanded', 'false');
    await user.click(heading());
    first.unmount();

    renderDemo({ defaultCollapsed: true });
    expect(heading()).toHaveAttribute('aria-expanded', 'true');
  });

  it('still works when the browser blocks storage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const user = userEvent.setup();
    renderDemo();
    await user.click(heading());
    expect(heading()).toHaveAttribute('aria-expanded', 'false');
  });

  it('shows more in steps and says how many are left', async () => {
    const user = userEvent.setup();
    renderDemo();
    expect(shown()).toEqual(['one', 'two']);
    await user.click(screen.getByRole('button', { name: 'Show more (3)' }));
    expect(shown()).toEqual(['one', 'two', 'three', 'four']);
    await user.click(screen.getByRole('button', { name: 'Show more (1)' }));
    expect(shown()).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /Show more/ })).not.toBeInTheDocument();
  });

  it('keeps what was revealed across collapsing', async () => {
    const user = userEvent.setup();
    renderDemo();
    await user.click(screen.getByRole('button', { name: 'Show more (3)' }));
    await user.click(heading());
    await user.click(heading());
    expect(shown()).toHaveLength(4);
  });
});
