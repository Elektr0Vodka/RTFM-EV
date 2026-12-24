import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { UrlPreviewCard } from '../components/UrlPreviewCard';
import { api } from '../api';
import {
  getLinkPreviewSites,
  LINK_PREVIEW_SITES_KEY,
  removeLinkPreviewSite,
} from '../utils/linkPreviewSites';

vi.mock('../api', () => ({ api: { unfurl: vi.fn() } }));

const unfurl = api.unfurl as unknown as ReturnType<typeof vi.fn>;

// The card remembers asked-for links while the app is open, so each test uses its own.
let next = 0;
const link = () => `https://site${++next}.example/page`;

describe('UrlPreviewCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.removeItem(LINK_PREVIEW_SITES_KEY);
  });

  it('fetches nothing until the user asks', async () => {
    unfurl.mockResolvedValue({ url: 'https://x.com', title: 'Hello', site_name: 'X' });
    const url = link();
    const { unmount } = render(<UrlPreviewCard url={url} />);
    expect(unfurl).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Show preview' }));
    await waitFor(() => expect(screen.getByText('Hello')).toBeInTheDocument());

    // Scrolled away and back: the link stays asked for.
    unmount();
    render(<UrlPreviewCard url={url} />);
    await waitFor(() => expect(screen.getByText('Hello')).toBeInTheDocument());
  });

  it('loads by itself for a listed site after one click', async () => {
    unfurl.mockResolvedValue({ url: 'https://x.com', title: 'Hello' });
    const url = link();
    const site = new URL(url).host;
    const { unmount } = render(<UrlPreviewCard url={url} />);

    fireEvent.click(screen.getByRole('button', { name: `Always for ${site}` }));
    await waitFor(() => expect(screen.getByText('Hello')).toBeInTheDocument());
    expect(getLinkPreviewSites()).toEqual([site]);

    unmount();
    unfurl.mockClear();
    render(<UrlPreviewCard url={`https://${site}/other`} />);
    await waitFor(() => expect(unfurl).toHaveBeenCalled());

    removeLinkPreviewSite(site);
    expect(getLinkPreviewSites()).toEqual([]);
  });

  it('says so when an asked-for preview is not there', async () => {
    unfurl.mockRejectedValue(new Error('nope'));
    const { container } = render(<UrlPreviewCard url={link()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show preview' }));

    await waitFor(() => expect(screen.getByText('No preview for this link')).toBeInTheDocument());
    expect(container.querySelector('a')).toBeNull();
  });

  it('stays quiet for a listed site with no metadata', async () => {
    unfurl.mockResolvedValue({ url: 'https://x.com' });
    const url = link();
    localStorage.setItem(LINK_PREVIEW_SITES_KEY, JSON.stringify([new URL(url).host]));
    const { container } = render(<UrlPreviewCard url={url} />);

    await waitFor(() => expect(unfurl).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toBe(''));
  });
});
