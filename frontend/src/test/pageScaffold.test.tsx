import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';

import { PageBody, PageHeader, PageShell } from '../components/ui/page';
import { PageTabs, type PageTabItem } from '../components/ui/tabs';

type Tab = 'one' | 'two' | 'three';
const ITEMS: PageTabItem<Tab>[] = [
  { value: 'one', label: 'One' },
  { value: 'two', label: 'Two', badge: <span>(3)</span> },
  { value: 'three', label: 'Three' },
];

function TabbedPage({ onChange }: { onChange?: (tab: Tab) => void }) {
  const [tab, setTab] = useState<Tab>('one');
  return (
    <PageShell>
      <PageHeader
        title="Page title"
        tabs={
          <PageTabs
            value={tab}
            onValueChange={(next) => {
              setTab(next);
              onChange?.(next);
            }}
            items={ITEMS}
            aria-label="Page sections"
          />
        }
      />
      <PageBody>content {tab}</PageBody>
    </PageShell>
  );
}

describe('PageHeader', () => {
  it('renders the title as a level 2 heading with icon, subtitle and actions', () => {
    render(
      <PageHeader
        title="Mesh Health"
        icon={Activity}
        subtitle="What the mesh looks like"
        actions={<button type="button">Refresh</button>}
      />
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Mesh Health' })).toBeTruthy();
    expect(screen.getByText('What the mesh looks like')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
  });

  it('keeps the classes the MCEU theme matches on', () => {
    const { container } = render(<PageHeader title="Title" />);
    const bar = container.querySelector('[data-slot="page-header"]')!;
    expect(bar.className).toContain('border-b');
    expect(bar.className).toContain('border-border');
    expect(bar.className).toContain('px-4');
    const h2 = bar.querySelector('h2')!;
    expect(h2.classList.contains('font-semibold')).toBe(true);
    expect(h2.classList.contains('text-base')).toBe(true);
  });

  it('hides the subtitle below md only when asked', () => {
    const { rerender } = render(<PageHeader title="T" subtitle="Sub" />);
    expect(screen.getByText('Sub').className).not.toContain('hidden');
    rerender(<PageHeader title="T" subtitle="Sub" subtitleHiddenOnMobile />);
    expect(screen.getByText('Sub').className).toContain('hidden md:block');
  });

  it('renders a labelled back button that calls onBack', () => {
    const onBack = vi.fn();
    render(<PageHeader title="Asset" onBack={onBack} backLabel="Back to fleet" />);
    fireEvent.click(screen.getByRole('button', { name: 'Back to fleet' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('renders no back button without onBack', () => {
    render(<PageHeader title="Asset" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('PageBody', () => {
  it('scrolls and pads by default, and can opt out of both', () => {
    const { rerender } = render(<PageBody data-testid="body" />);
    const body = screen.getByTestId('body');
    expect(body.className).toContain('overflow-y-auto');
    expect(body.className).toContain('p-4');
    rerender(<PageBody data-testid="body" padded={false} scroll={false} />);
    expect(body.className).not.toContain('overflow-y-auto');
    expect(body.className).not.toContain('p-4');
  });
});

describe('PageTabs', () => {
  it('renders a labelled tablist with one selected tab', () => {
    render(<TabbedPage />);
    expect(screen.getByRole('tablist', { name: 'Page sections' })).toBeTruthy();
    const tabs = screen.getAllByRole('tab');
    expect(tabs).toHaveLength(3);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    expect(tabs[1].getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('tab', { name: /^Two/ })).toBeTruthy();
  });

  it('selects a tab on click', async () => {
    const onChange = vi.fn();
    render(<TabbedPage onChange={onChange} />);
    await userEvent.click(screen.getByRole('tab', { name: 'Three' }));
    expect(onChange).toHaveBeenCalledWith('three');
    expect(screen.getByRole('tab', { name: 'Three' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('content three')).toBeTruthy();
  });

  it('moves and selects with the arrow keys, wrapping at the ends', async () => {
    const user = userEvent.setup();
    render(<TabbedPage />);
    await user.click(screen.getByRole('tab', { name: 'One' }));
    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: /^Two/ }));
    expect(screen.getByText('content two')).toBeTruthy();
    await user.keyboard('{ArrowRight}{ArrowRight}');
    expect(document.activeElement).toBe(screen.getByRole('tab', { name: 'One' }));
    await user.keyboard('{ArrowLeft}');
    expect(screen.getByText('content three')).toBeTruthy();
    await user.keyboard('{Home}');
    expect(screen.getByText('content one')).toBeTruthy();
  });

  it('is a sideways-scrolling strip below md with coarse-pointer touch targets', () => {
    render(<TabbedPage />);
    const list = screen.getByRole('tablist');
    expect(list.className).toContain('overflow-x-auto');
    expect(list.className).toContain('md:flex-wrap');
    expect(list.className).toContain('md:overflow-x-visible');
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab.className).toContain('shrink-0');
      expect(tab.className).toContain('whitespace-nowrap');
      expect(tab.className).toContain('pointer-coarse:min-h-10');
    }
  });

  it('scrolls the strip so the newly active tab is in view', async () => {
    render(<TabbedPage />);
    const list = screen.getByRole('tablist');
    const tabs = screen.getAllByRole('tab');
    // jsdom has no layout: give the strip and tabs a size, 100 px wide tabs in a 150 px strip.
    Object.defineProperty(list, 'clientWidth', { configurable: true, value: 150 });
    tabs.forEach((tab, i) => {
      Object.defineProperty(tab, 'offsetLeft', { configurable: true, value: i * 100 });
      Object.defineProperty(tab, 'offsetWidth', { configurable: true, value: 100 });
    });
    list.scrollLeft = 0;
    await userEvent.click(tabs[2]);
    // right edge 300 + 24 margin - 150 visible = 174
    expect(list.scrollLeft).toBe(174);
    await userEvent.click(tabs[0]);
    // left edge 0 - 24 margin, clamped by the browser; jsdom stores the value as given or 0
    expect(list.scrollLeft).toBeLessThanOrEqual(0);
  });
});
