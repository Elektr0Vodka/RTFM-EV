import { cloneElement, isValidElement, useContext } from 'react';
import { ResponsiveContainer as RechartsResponsiveContainer } from 'recharts';
import { expandedChartHeight, useChartExpanded } from './ChartExpand';
import { PlotProbe, PlotStoreContext } from './markPlot';

type Props = React.ComponentProps<typeof RechartsResponsiveContainer>;

/**
 * Recharts' ResponsiveContainer, but taller inside the large chart panel. A
 * drop-in: charts import this one so the panel can grow them without each
 * chart knowing about it. For event marks it also asks the chart where its plot
 * is, while there are any.
 */
export function ResponsiveContainer(props: Props) {
  const expanded = useChartExpanded();
  const store = useContext(PlotStoreContext);
  const chart = props.children;
  const probed =
    store && isValidElement<{ children?: React.ReactNode }>(chart)
      ? cloneElement(chart, undefined, chart.props.children, <PlotProbe store={store} />)
      : chart;
  if (!expanded) {
    return <RechartsResponsiveContainer {...props}>{probed}</RechartsResponsiveContainer>;
  }
  const min = expandedChartHeight();
  const height = typeof props.height === 'number' ? Math.max(props.height, min) : min;
  return (
    <RechartsResponsiveContainer {...props} height={height}>
      {probed}
    </RechartsResponsiveContainer>
  );
}
