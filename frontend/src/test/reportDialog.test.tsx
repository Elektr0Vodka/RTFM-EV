import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { ReportButton } from '../components/report/ReportButton';
import { ReportDialog } from '../components/report/ReportDialog';
import { issueUrl, pageName } from '../utils/bugReport';
import { copyText } from '../utils/clipboard';
import { setSavedReportButton } from '../utils/reportButtonPreference';

vi.mock('../utils/clipboard', () => ({ copyText: vi.fn(() => Promise.resolve()) }));

const NEW = 'https://github.com/Elektr0Vodka/RTFM-EV/issues/new';

const renderDialog = () => render(<ReportDialog open onOpenChange={() => {}} />);
const issueLink = () => screen.getByRole('link', { name: 'Open issue page' });
const preview = () => screen.getByLabelText('Text that will be copied');

describe('report helpers', () => {
  it('maps each category to its template, without labels', () => {
    expect(issueUrl('bug', 'Map is blank')).toBe(
      `${NEW}?template=bug_report.md&title=Map+is+blank`
    );
    expect(issueUrl('feature', '')).toBe(`${NEW}?template=feature_request.md`);
    expect(issueUrl('question', '')).toBe(NEW);
  });

  it('names the page without chat keys, names or positions', () => {
    expect(pageName('#contact/abcdef012345/Carol')).toBe('contact');
    expect(pageName('#map/focus/52.1,4.9')).toBe('map');
    expect(pageName('#settings/about')).toBe('settings/about');
    expect(pageName('')).toBe('home');
  });
});

describe('ReportButton', () => {
  beforeEach(() => localStorage.clear());

  it('is hidden until switched on, and hides again', () => {
    const { rerender } = render(<ReportButton />);
    expect(screen.queryByRole('button', { name: 'Report a bug' })).not.toBeInTheDocument();

    setSavedReportButton(true);
    rerender(<ReportButton />);
    expect(screen.getByRole('button', { name: 'Report a bug' })).toBeInTheDocument();

    setSavedReportButton(false);
    rerender(<ReportButton />);
    expect(screen.queryByRole('button', { name: 'Report a bug' })).not.toBeInTheDocument();
  });
});

describe('ReportDialog', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.mocked(copyText).mockClear();
    window.location.hash = '#map/focus/52.1,4.9';
    vi.spyOn(api, 'getDiagnosticsSummary').mockResolvedValue({
      anonymized: true,
      lines: [{ label: 'app', value: '1.0 (abc), Docker' }],
    });
    URL.createObjectURL = vi.fn(() => 'blob:shot');
    URL.revokeObjectURL = vi.fn();
  });

  it('copies exactly the text it shows, and keeps it out of the issue URL', async () => {
    renderDialog();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Map is blank' } });
    fireEvent.change(screen.getByLabelText('Description'), {
      target: { value: 'Secret words from Carol' },
    });
    await waitFor(() => expect(preview().textContent).toContain('1.0 (abc), Docker'));

    fireEvent.click(screen.getByRole('button', { name: 'Copy report' }));

    const copied = vi.mocked(copyText).mock.calls[0][0];
    expect(copied).toBe(preview().textContent);
    expect(copied).toContain('## 📝 Problem Description\nSecret words from Carol');
    expect(copied).toContain('- **Page:** map\n');
    expect(copied).not.toContain('52.1');
    expect(issueLink()).toHaveAttribute('href', `${NEW}?template=bug_report.md&title=Map+is+blank`);
    expect(issueLink().getAttribute('href')).not.toMatch(/Secret|Carol|Docker/);
  });

  it('leaves diagnostics out of a feature request unless asked', async () => {
    renderDialog();
    await waitFor(() => expect(preview().textContent).toContain('Docker'));

    fireEvent.click(screen.getByRole('radio', { name: 'Feature request' }));

    expect(preview().textContent).not.toContain('Docker');
    expect(preview().textContent).toContain('## 💡 What would you like to see?');
    expect(issueLink()).toHaveAttribute('href', `${NEW}?template=feature_request.md`);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Include diagnostics' }));
    expect(preview().textContent).toContain('Docker');
  });

  it('previews picked and pasted screenshots without sending them anywhere', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    renderDialog();
    const png = new File(['x'], 'a.png', { type: 'image/png' });

    fireEvent.change(screen.getByTestId('screenshot-file'), { target: { files: [png] } });
    fireEvent.paste(screen.getByRole('dialog'), { clipboardData: { files: [png] } });

    expect(screen.getAllByRole('img', { name: /Screenshot \d/ })).toHaveLength(2);
    expect(screen.getByText(/can show names, messages, keys and positions/)).toBeInTheDocument();
    const first = screen.getAllByRole('listitem')[0];
    fireEvent.click(within(first).getByRole('button', { name: 'Remove' }));
    expect(screen.getAllByRole('img', { name: /Screenshot \d/ })).toHaveLength(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:shot');
    expect(fetchSpy).not.toHaveBeenCalled();
    // jsdom has no screen capture, so only file and paste are offered.
    expect(screen.queryByRole('button', { name: 'Capture screen' })).not.toBeInTheDocument();
  });
});
