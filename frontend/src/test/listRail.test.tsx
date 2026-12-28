import { useRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ListRail, type RailMark } from '../components/ui/list-rail';

const ROW = 40;
const HEIGHT = 600;

/** jsdom has no layout: the sizes the rail reads come from here. */
function size(element: HTMLElement, height: number, rows: number, rowHeight = ROW) {
  Object.defineProperty(element, 'clientHeight', { configurable: true, value: height });
  Object.defineProperty(element, 'scrollHeight', { configurable: true, value: rows * rowHeight });
}

const every = (rows: number, step: number) => (max: number) => {
  const marks: RailMark[] = [];
  for (let start = 0; start < rows && marks.length < max; start += step) {
    const count = Math.min(step, rows - start);
    marks.push({
      id: `m${start}`,
      start,
      count,
      label: `L${start}`,
      countLabel: `${count} contacts`,
    });
  }
  return marks;
};

interface Props {
  totalRows?: number;
  rowCount?: number;
  rowHeight?: number;
  height?: number;
  buildMarks?: (max: number) => RailMark[];
  onJump?: (row: number) => void;
}

const defaultMarks = every(1000, 100);

function Harness({
  totalRows = 1000,
  rowCount = totalRows,
  rowHeight = ROW,
  height = HEIGHT,
  buildMarks = defaultMarks,
  onJump = () => {},
}: Props) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  return (
    <>
      <div
        data-testid="list"
        ref={(el) => {
          scrollRef.current = el;
          if (el) size(el, height, rowCount, rowHeight);
        }}
      >
        <div data-testid="content" />
      </div>
      <ListRail
        label="Jump in the list"
        scrollRef={scrollRef}
        totalRows={totalRows}
        rowCount={rowCount}
        rowHeight={rowHeight}
        buildMarks={buildMarks}
        onJump={onJump}
      />
    </>
  );
}

const strip = () => document.querySelector<HTMLElement>('[data-slot="list-rail-strip"]');
const ticks = () => screen.getAllByRole('button');
const current = () => ticks().filter((b) => b.getAttribute('aria-current') === 'location');
const names = (list: HTMLElement[]) => list.map((b) => b.getAttribute('aria-label'));
const pass = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
function scrollTo(top: number) {
  const list = screen.getByTestId('list');
  list.scrollTop = top;
  fireEvent.scroll(list);
  pass(20);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('ListRail: when it shows', () => {
  it('takes no room beside a list of two screens or less', () => {
    render(<Harness totalRows={30} />);
    expect(strip()).toBeNull();
  });

  it('keeps its strip, without ticks, while a filter leaves a short list', () => {
    render(<Harness totalRows={1000} rowCount={10} />);
    expect(strip()).not.toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it('shows no ticks when there is one group', () => {
    render(<Harness buildMarks={every(1000, 1000)} />);
    expect(strip()).not.toBeNull();
    expect(screen.queryByRole('navigation')).toBeNull();
  });

  it.each([
    // 24 px per tick, after the 144 px the group's name and the edges take.
    [600, 19],
    [384, 10],
    [160, 2],
    [2000, 24],
  ])('asks for the marks that fit in %i px', (height, max) => {
    const buildMarks = vi.fn(defaultMarks);
    render(<Harness height={height} buildMarks={buildMarks} />);
    expect(buildMarks).toHaveBeenLastCalledWith(max);
  });
});

describe('ListRail: ticks', () => {
  it('names each tick with its count and jumps to its first row', () => {
    const onJump = vi.fn();
    render(<Harness onJump={onJump} />);
    expect(screen.getByRole('navigation', { name: 'Jump in the list' })).toBeInTheDocument();
    expect(names(ticks())[1]).toBe('L100, 100 contacts');
    fireEvent.click(ticks()[1]);
    expect(onJump).toHaveBeenCalledWith(100);
  });

  it('marks the group at the top of the list', () => {
    render(<Harness />);
    expect(names(current())).toEqual(['L0, 100 contacts']);
    scrollTo(ROW * 270);
    expect(names(current())).toEqual(['L200, 100 contacts']);
  });

  it('marks the last group at the end of the list', () => {
    // 18 groups of 5 rows: the last two never reach the top.
    render(<Harness totalRows={90} buildMarks={every(90, 5)} />);
    const shown = () => ticks().findIndex((b) => b.hasAttribute('aria-current'));
    scrollTo(90 * ROW - HEIGHT);
    expect(shown()).toBe(17);

    // A tick clicked there stays the current one, until the list leaves its end.
    // The list cannot move, so no scroll event comes.
    fireEvent.click(ticks()[16]);
    expect(shown()).toBe(16);
    scrollTo(0);
    expect(shown()).toBe(0);
  });

  it('follows rows that get taller after it was drawn', () => {
    const observed = new Map<Element, () => void>();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(private readonly tell: () => void) {}
        observe(element: Element) {
          observed.set(element, this.tell);
        }
        disconnect() {}
      }
    );
    render(<Harness />);
    const list = screen.getByTestId('list');
    size(list, HEIGHT, 400);
    scrollTo(400 * ROW - HEIGHT);
    expect(names(current())).toEqual(['L900, 100 contacts']);
    size(list, HEIGHT, 1000);
    act(() => observed.get(screen.getByTestId('content'))?.());
    pass(20);
    expect(names(current())).toEqual(['L300, 100 contacts']);
    vi.unstubAllGlobals();
  });

  it('stops a jump that still runs when the wheel turns over the list', () => {
    render(<Harness />);
    const list = screen.getByTestId('list');
    list.scrollTo = vi.fn();
    fireEvent.wheel(list, { deltaY: 120 });
    expect(list.scrollTo).not.toHaveBeenCalled();
    fireEvent.click(ticks()[3]);
    list.scrollTop = 500;
    fireEvent.wheel(list, { deltaY: 120 });
    fireEvent.wheel(list, { deltaY: 120 });
    expect(list.scrollTo).toHaveBeenCalledTimes(1);
    expect(list.scrollTo).toHaveBeenCalledWith({ top: 500, behavior: 'instant' });
  });

  it('passes the wheel on to the list, but leaves zooming alone', () => {
    render(<Harness />);
    const list = screen.getByTestId('list');
    list.scrollBy = vi.fn();
    fireEvent.wheel(ticks()[3], { deltaY: 120 });
    expect(list.scrollBy).toHaveBeenLastCalledWith({ top: 120, behavior: 'instant' });
    // Firefox can count in lines, and any browser in pages.
    fireEvent.wheel(ticks()[3], { deltaY: 3, deltaMode: 1 });
    expect(list.scrollBy).toHaveBeenLastCalledWith({ top: 3 * ROW, behavior: 'instant' });
    fireEvent.wheel(ticks()[3], { deltaY: -1, deltaMode: 2 });
    expect(list.scrollBy).toHaveBeenLastCalledWith({ top: -HEIGHT, behavior: 'instant' });
    fireEvent.wheel(ticks()[3], { deltaY: 120, ctrlKey: true });
    expect(list.scrollBy).toHaveBeenCalledTimes(3);
  });

  it('follows a list that gets shorter while it is scrolled down', () => {
    const { rerender } = render(<Harness />);
    scrollTo(ROW * 900);
    expect(names(current())).toEqual(['L900, 100 contacts']);
    // The browser moves a list back when it no longer reaches that far.
    screen.getByTestId('list').scrollTop = ROW * 60;
    rerender(<Harness rowCount={75} buildMarks={every(75, 25)} />);
    pass(20);
    expect(names(ticks())).toHaveLength(3);
    expect(names(current())).toEqual(['L50, 25 contacts']);
  });

  it('follows a change of row height', () => {
    const { rerender } = render(<Harness />);
    scrollTo(ROW * 300);
    expect(names(current())).toEqual(['L300, 100 contacts']);
    rerender(<Harness rowHeight={60} />);
    pass(20);
    expect(names(current())).toEqual(['L200, 100 contacts']);
  });
});

describe('ListRail: fading', () => {
  const idle = () => strip()!.getAttribute('data-idle');

  it('fades after 3 s and goes after 15 s, and only its own list brings it back', () => {
    render(<Harness />);
    expect(idle()).toBe('awake');
    pass(2900);
    expect(idle()).toBe('awake');
    pass(200);
    expect(idle()).toBe('faded');
    pass(12_000);
    expect(idle()).toBe('gone');
    fireEvent.pointerMove(document.body);
    expect(idle()).toBe('gone');
    fireEvent.pointerMove(screen.getByTestId('list'));
    expect(idle()).toBe('awake');
  });

  it('stays while the pointer is on it', () => {
    render(<Harness />);
    fireEvent.pointerEnter(strip()!);
    pass(20_000);
    expect(idle()).toBe('awake');
    fireEvent.pointerLeave(strip()!);
    pass(16_000);
    expect(idle()).toBe('gone');
  });

  it('stays while the keyboard is on it, but not after a mouse click', () => {
    render(<Harness />);
    act(() => ticks()[0].focus());
    pass(20_000);
    expect(idle()).toBe('awake');
    act(() => ticks()[0].blur());

    fireEvent.pointerDown(ticks()[1]);
    act(() => ticks()[1].focus());
    fireEvent.click(ticks()[1]);
    pass(16_000);
    expect(ticks()[1]).toHaveFocus();
    expect(idle()).toBe('gone');

    // Nor does a key that does nothing on the rail.
    fireEvent.keyDown(ticks()[1], { key: 'Control' });
    pass(16_000);
    expect(idle()).toBe('gone');
  });

  it('comes back when the keyboard reaches it', () => {
    render(<Harness />);
    pass(16_000);
    act(() => ticks()[0].focus());
    expect(idle()).toBe('awake');
  });
});

describe('ListRail: keyboard', () => {
  const stops = () => ticks().filter((b) => b.tabIndex === 0);

  it('is one tab stop with the arrow keys, Home and End inside', () => {
    render(<Harness />);
    expect(stops()).toEqual([ticks()[0]]);
    act(() => ticks()[0].focus());
    fireEvent.keyDown(ticks()[0], { key: 'ArrowDown' });
    expect(ticks()[1]).toHaveFocus();
    expect(stops()).toEqual([ticks()[1]]);
    fireEvent.keyDown(ticks()[1], { key: 'End' });
    expect(ticks()[9]).toHaveFocus();
    fireEvent.keyDown(ticks()[9], { key: 'ArrowDown' });
    expect(ticks()[9]).toHaveFocus();
    fireEvent.keyDown(ticks()[9], { key: 'ArrowUp' });
    expect(ticks()[8]).toHaveFocus();
    fireEvent.keyDown(ticks()[8], { key: 'Home' });
    expect(ticks()[0]).toHaveFocus();
  });

  it('keeps its place when a group appears above the focused tick', () => {
    const { rerender } = render(<Harness />);
    act(() => ticks()[2].focus());
    const first: RailMark = {
      id: 'new',
      start: 0,
      count: 1,
      label: 'New',
      countLabel: '1 contact',
    };
    rerender(<Harness buildMarks={(max) => [first, ...every(1000, 100)(max)]} />);
    expect(ticks()[3]).toHaveFocus();
    expect(stops()).toEqual([ticks()[3]]);
    fireEvent.keyDown(ticks()[3], { key: 'ArrowDown' });
    expect(ticks()[4]).toHaveFocus();
  });

  it('goes back to the current tick when the focused one is gone', () => {
    const { rerender } = render(<Harness />);
    act(() => ticks()[9].focus());
    rerender(<Harness rowCount={200} buildMarks={every(200, 50)} />);
    pass(20);
    expect(stops()).toEqual(current());
  });

  it('survives losing the tick that has the focus, and fades again', () => {
    const { rerender } = render(<Harness />);
    act(() => ticks()[0].focus());
    fireEvent.keyDown(ticks()[0], { key: 'End' });
    rerender(<Harness rowCount={200} buildMarks={every(200, 100)} />);
    pass(20);
    expect(stops()).toHaveLength(1);
    pass(16_000);
    expect(strip()!.getAttribute('data-idle')).toBe('gone');
  });
});
