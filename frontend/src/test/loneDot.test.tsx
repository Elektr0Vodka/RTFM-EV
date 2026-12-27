import { describe, expect, it } from 'vitest';

import { loneDot } from '../components/charts/loneDot';

describe('loneDot', () => {
  it('draws only a point with a gap on both sides', () => {
    const dot = loneDot([4, null, 0, null, 5, 6, undefined, 7], 'red');
    const drawn = [0, 1, 2, 3, 4, 5, 6, 7].filter(
      (index) => dot({ index, cx: 1, cy: 1 }).type === 'circle'
    );
    expect(drawn).toEqual([0, 2, 7]);
  });
});
