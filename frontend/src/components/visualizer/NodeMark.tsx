import { SHAPES, type NodeRole } from './nodeRoles';

const R = 6;
const corners = (n: number, reach: number) =>
  Array.from({ length: n }, (_, i) => {
    const angle = (2 * Math.PI * i) / n;
    return `${(Math.sin(angle) * reach * R).toFixed(2)},${(-Math.cos(angle) * reach * R).toFixed(2)}`;
  }).join(' ');

/** The shape of a role as the graph draws it, for a legend. */
export function NodeMark({ role, color }: { role: NodeRole; color: string }) {
  const { square, openRing, self } = SHAPES;
  return (
    <svg
      width="20"
      height="20"
      viewBox="-10 -10 20 20"
      aria-hidden
      data-testid={`node-mark-${role}`}
      className="shrink-0"
      style={{ color }}
      fill="currentColor"
    >
      {role === 'repeater' && <circle r={R} />}
      {role === 'companion' && (
        <rect
          x={-square.half * R}
          y={-square.half * R}
          width={2 * square.half * R}
          height={2 * square.half * R}
          rx={square.corner * R}
        />
      )}
      {role === 'room' && <polygon points={corners(4, SHAPES.diamond)} />}
      {role === 'sensor' && <polygon points={corners(3, SHAPES.triangle)} />}
      {role === 'unknown' && (
        <circle
          r={openRing.radius * R}
          fill="none"
          stroke="currentColor"
          strokeWidth={2 * openRing.half * R}
        />
      )}
      {role === 'self' && (
        <>
          <circle r={self.dot * R * 1.4} />
          <circle
            r={self.radius * R * 1.4}
            fill="none"
            stroke="currentColor"
            strokeWidth={2 * self.half * R * 1.4}
          />
        </>
      )}
    </svg>
  );
}
