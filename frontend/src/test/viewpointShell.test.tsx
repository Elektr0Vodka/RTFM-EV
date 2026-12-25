import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ReportButton } from '../components/report/ReportButton';
import { OwnRadioOnly } from '../components/viewpoint/OwnRadioOnly';
import { ViewpointBanner } from '../components/viewpoint/ViewpointBanner';
import { ViewpointSwitch } from '../components/viewpoint/ViewpointSwitch';
import { useMarkLanOnScreen } from '../stores/lanOnScreen';
import {
  applyViewpointOverview,
  resetViewpointStore,
  setViewpoint,
} from '../stores/viewpointStore';
import { setSavedReportButton } from '../utils/reportButtonPreference';
import { SHED, lanOverview } from './viewpointFixtures';

function show() {
  return render(
    <>
      <ViewpointSwitch />
      <ViewpointBanner />
      <OwnRadioOnly>
        <p>own data</p>
      </OwnRadioOnly>
    </>
  );
}

beforeEach(() => {
  localStorage.clear();
  resetViewpointStore();
});
afterEach(() => act(resetViewpointStore));

describe('the viewpoint in the app shell', () => {
  it('shows nothing of it while the setting is off', () => {
    act(() => applyViewpointOverview(lanOverview({ viewpoints: false })));
    const { container } = show();
    expect(container.textContent).toBe('own data');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the switch, and nothing else on our own radio', () => {
    act(() => applyViewpointOverview(lanOverview()));
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Viewpoint: My radio' }));
    const names = screen.getAllByRole('menuitemradio').map((item) => item.textContent);
    expect(names).toEqual(['My radio', 'Attic', 'Shed', 'Merged']);
    expect(screen.queryByTestId('viewpoint-banner')).toBeNull();
    expect(screen.getByText('own data')).toBeTruthy();
  });

  it('says whose data shows, and hides what is our own radio only', () => {
    act(() => applyViewpointOverview(lanOverview()));
    show();
    fireEvent.click(screen.getByRole('button', { name: /Viewpoint/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Shed' }));
    expect(screen.getByTestId('viewpoint-banner').textContent).toContain('Shed');
    expect(screen.queryByText('own data')).toBeNull();
    const notice = screen.getByTestId('own-radio-only');
    expect(notice.textContent).toContain('This part shows your own radio only');
    fireEvent.click(within(notice).getByRole('button', { name: 'Back to My radio' }));
    expect(screen.getByText('own data')).toBeTruthy();
    expect(screen.queryByTestId('viewpoint-banner')).toBeNull();
  });

  it('lets the sources of Merged be picked, at least one', () => {
    act(() => applyViewpointOverview(lanOverview()));
    act(() => setViewpoint({ kind: 'merged' }));
    show();
    const banner = within(screen.getByTestId('viewpoint-banner'));
    const boxes = banner.getAllByRole('checkbox');
    expect(
      boxes.map(
        (box) => box.getAttribute('aria-checked') ?? String((box as HTMLInputElement).checked)
      )
    ).toEqual(['true', 'true', 'true']);
    fireEvent.click(banner.getByLabelText('My radio'));
    fireEvent.click(banner.getByLabelText('Attic'));
    expect(banner.getByLabelText('Shed')).toHaveProperty('disabled', true);
  });

  it('has no report button, whose screenshot is meant for a public issue', () => {
    setSavedReportButton(true);
    act(() => applyViewpointOverview(lanOverview()));
    render(<ReportButton />);
    expect(screen.getByRole('button')).toBeTruthy();
    act(() => setViewpoint({ kind: 'merged' }));
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('has no report button while something of an observer is on the screen', () => {
    const Lan = ({ active }: { active: boolean }) => {
      useMarkLanOnScreen(active);
      return null;
    };
    setSavedReportButton(true);
    const page = (first: boolean, second: boolean) => (
      <>
        <ReportButton />
        <Lan active={first} />
        <Lan active={second} />
      </>
    );
    const { rerender } = render(page(false, false));
    expect(screen.getByRole('button')).toBeTruthy();
    rerender(page(true, true));
    expect(screen.queryByRole('button')).toBeNull();
    rerender(page(false, true));
    expect(screen.queryByRole('button')).toBeNull();
    rerender(page(false, false));
    expect(screen.getByRole('button')).toBeTruthy();
  });

  it('falls back to our own radio when the observer is switched off', () => {
    act(() => applyViewpointOverview(lanOverview()));
    act(() => setViewpoint({ kind: 'observer', key: SHED }));
    show();
    expect(screen.queryByText('own data')).toBeNull();
    act(() => applyViewpointOverview(lanOverview({ enabled: false })));
    expect(screen.getByText('own data')).toBeTruthy();
  });
});
