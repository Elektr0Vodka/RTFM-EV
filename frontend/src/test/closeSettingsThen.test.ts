import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { closeSettingsThen } from '../utils/closeSettingsThen';

describe('closeSettingsThen', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('navigates after the history step that closing settings causes', () => {
    const order: string[] = [];
    const onRouterPop = () => order.push('router');
    window.addEventListener('popstate', onRouterPop);
    closeSettingsThen(
      () => order.push('close'),
      () => order.push('navigate')
    );
    expect(order).toEqual(['close']);

    window.dispatchEvent(new PopStateEvent('popstate'));
    vi.advanceTimersByTime(0);
    expect(order).toEqual(['close', 'router', 'navigate']);

    // Neither the timeout nor a later history step navigates again.
    vi.advanceTimersByTime(1000);
    window.dispatchEvent(new PopStateEvent('popstate'));
    vi.advanceTimersByTime(0);
    expect(order.filter((step) => step === 'navigate')).toHaveLength(1);
    window.removeEventListener('popstate', onRouterPop);
  });

  it('navigates after a short wait when closing causes no history step', () => {
    const navigate = vi.fn();
    closeSettingsThen(() => {}, navigate);
    expect(navigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(400);
    expect(navigate).toHaveBeenCalledTimes(1);
  });
});
