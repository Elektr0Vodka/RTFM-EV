import { useState } from 'react';

import { useViewpoint } from '../../stores/viewpointStore';
import { BASE_TIME_RANGES } from '../../utils/timeRanges';
import { HOUR } from '../../utils/viewpointTraffic';

const DAY = 24 * HOUR;
const RANGES = BASE_TIME_RANGES.filter(({ seconds }) => (seconds ?? 0) >= DAY);

/** The windows of the map and the node list: never longer than observers' data is kept. */
export function useHeardWithin() {
  const { historyDays } = useViewpoint();
  const [chosen, setChosen] = useState('7d');
  const ranges = RANGES.filter(({ seconds }) => (seconds ?? 0) <= Math.max(1, historyDays) * DAY);
  const range = ranges.find(({ id }) => id === chosen) ?? ranges[ranges.length - 1];
  return { ranges, id: range.id, hours: (range.seconds ?? DAY) / HOUR, choose: setChosen };
}
