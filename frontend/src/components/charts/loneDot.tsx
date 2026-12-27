import type { Key, ReactElement } from 'react';

interface DotProps {
  key?: Key | null;
  index?: number;
  cx?: number;
  cy?: number;
}

/**
 * The `dot` of a line with gaps: a point with a gap on both sides has no line, so without
 * a dot it cannot be seen. `values` are those of the rows that are drawn, in their order.
 */
export function loneDot(values: readonly unknown[], color: string) {
  const known = (index: number) => values[index] !== null && values[index] !== undefined;
  return function LoneDot({ key, index = -1, cx, cy }: DotProps): ReactElement {
    const alone = known(index) && !known(index - 1) && !known(index + 1);
    if (!alone || cx === undefined || cy === undefined) return <g key={key} />;
    return <circle key={key} cx={cx} cy={cy} r={2} fill={color} />;
  };
}
