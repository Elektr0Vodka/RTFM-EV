import { render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { railRowsThatFit, useRailRows } from '../../map/controls/useRailRows';

describe('railRowsThatFit', () => {
  it('counts 40 px buttons with 10 px between them', () => {
    expect(railRowsThatFit(40, 16)).toBe(1);
    expect(railRowsThatFit(89, 16)).toBe(1);
    expect(railRowsThatFit(90, 16)).toBe(2);
    expect(railRowsThatFit(190, 16)).toBe(4);
    expect(railRowsThatFit(627, 16)).toBe(12);
  });

  it('never returns less than one row', () => {
    expect(railRowsThatFit(0, 16)).toBe(1);
    expect(railRowsThatFit(12, 16)).toBe(1);
  });

  it('follows the font size setting, which scales the buttons', () => {
    // 20 px root: buttons are 50 px with 12.5 px between them.
    expect(railRowsThatFit(190, 20)).toBe(3);
  });
});

function Rail({ buttons, enabled = true }: { buttons: number; enabled?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const rows = useRailRows(ref, enabled);
  return (
    <div data-testid="box">
      <div ref={ref} data-testid="rail" data-rows={rows ?? 'none'}>
        {Array.from({ length: buttons }, (_, i) => (
          <button key={i} type="button" />
        ))}
      </div>
    </div>
  );
}

/** jsdom lays nothing out: give every element this height. */
function boxHeight(height: number) {
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(height);
}

describe('useRailRows', () => {
  afterEach(() => vi.restoreAllMocks());

  it('gives one column of all buttons on a tall map', () => {
    boxHeight(627);
    render(<Rail buttons={4} />);
    expect(screen.getByTestId('rail')).toHaveAttribute('data-rows', '4');
  });

  it('gives fewer rows on a short map, so the rest flows into a second column', () => {
    boxHeight(107);
    render(<Rail buttons={4} />);
    expect(screen.getByTestId('rail')).toHaveAttribute('data-rows', '2');
  });

  it('leaves the CSS fallback in place while nothing is laid out', () => {
    boxHeight(0);
    render(<Rail buttons={4} />);
    expect(screen.getByTestId('rail')).toHaveAttribute('data-rows', 'none');
  });

  it('counts nothing while the column is not shown', () => {
    boxHeight(627);
    render(<Rail buttons={4} enabled={false} />);
    expect(screen.getByTestId('rail')).toHaveAttribute('data-rows', 'none');
  });
});
