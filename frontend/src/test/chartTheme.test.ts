import { describe, expect, it } from 'vitest';
import {
  CHART_AXIS_TICK,
  CHART_COLORS,
  CHART_GRID_PROPS,
  CHART_TOOLTIP_CONTENT_STYLE,
  CHART_TOOLTIP_STYLE,
} from '../components/charts/chartTheme';

// The values the charts wrote out by hand before they shared this module.
describe('chartTheme', () => {
  it('keeps the theme colour strings', () => {
    expect(CHART_COLORS).toEqual({
      grid: 'hsl(var(--border))',
      axisText: 'hsl(var(--muted-foreground))',
      tooltipBg: 'hsl(var(--popover))',
      tooltipText: 'hsl(var(--popover-foreground))',
      primary: 'hsl(var(--primary))',
    });
  });

  it('keeps the tooltip box, item and label styles', () => {
    expect(CHART_TOOLTIP_CONTENT_STYLE).toEqual({
      backgroundColor: 'hsl(var(--popover))',
      border: '1px solid hsl(var(--border))',
      borderRadius: '6px',
      fontSize: '11px',
      color: 'hsl(var(--popover-foreground))',
    });
    expect(CHART_TOOLTIP_STYLE).toEqual({
      contentStyle: CHART_TOOLTIP_CONTENT_STYLE,
      itemStyle: { color: 'hsl(var(--popover-foreground))' },
      labelStyle: { color: 'hsl(var(--muted-foreground))' },
    });
  });

  it('keeps the axis tick and grid props', () => {
    expect(CHART_AXIS_TICK).toEqual({ fontSize: 10, fill: 'hsl(var(--muted-foreground))' });
    expect(CHART_GRID_PROPS).toEqual({
      strokeDasharray: '3 3',
      stroke: 'hsl(var(--border))',
      vertical: false,
    });
  });
});
