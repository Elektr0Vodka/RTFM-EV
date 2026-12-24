import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { DiagnosticsCard } from '../components/settings/DiagnosticsCard';
import { copyText } from '../utils/clipboard';

vi.mock('../utils/clipboard', () => ({ copyText: vi.fn(() => Promise.resolve()) }));

const summary = (anonymize: boolean) => ({
  anonymized: anonymize,
  lines: [
    { label: 'app', value: '1.0 (abc), Docker' },
    { label: 'link', value: anonymize ? 'TCP 192.xxx.xxx.x0:5000' : 'TCP 192.168.1.50:5000' },
  ],
});

describe('DiagnosticsCard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, 'getDiagnosticsSummary').mockImplementation((a) => Promise.resolve(summary(a)));
  });

  it('starts anonymized and copies the block with a browser line', async () => {
    render(<DiagnosticsCard />);
    await screen.findByText(/192\.xxx\.xxx\.x0/);

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));

    expect(api.getDiagnosticsSummary).toHaveBeenCalledWith(true);
    await waitFor(() => expect(copyText).toHaveBeenCalled());
    const text = vi.mocked(copyText).mock.calls[0][0];
    const [app, browser, link] = text.split('\n');
    expect(app).toBe('app        1.0 (abc), Docker');
    expect(browser).toMatch(/^browser {4}.+, \d+x\d+, .+, EN$/);
    expect(link).toBe('link       TCP 192.xxx.xxx.x0:5000');
  });

  it('follows the switch in the block and in the snapshot link', async () => {
    render(<DiagnosticsCard />);
    await screen.findByText(/192\.xxx\.xxx\.x0/);
    const link = screen.getByRole('link', { name: 'Open debug support snapshot' });
    expect(link).toHaveAttribute('href', './api/debug?anonymize=true');

    fireEvent.click(screen.getByRole('checkbox', { name: /Anonymize/ }));

    // The masked block must not stay on screen under an unticked switch, or the reverse.
    expect(screen.queryByText(/192\.xxx/)).not.toBeInTheDocument();
    await screen.findByText(/192\.168\.1\.50/);
    expect(link).toHaveAttribute('href', './api/debug?anonymize=false');
  });

  it('says so when the block cannot be loaded and disables Copy', async () => {
    vi.spyOn(api, 'getDiagnosticsSummary').mockRejectedValue(new Error('down'));
    render(<DiagnosticsCard />);

    await screen.findByText('Could not load the diagnostics.');
    expect(screen.getByRole('button', { name: 'Copy' })).toBeDisabled();
  });
});
