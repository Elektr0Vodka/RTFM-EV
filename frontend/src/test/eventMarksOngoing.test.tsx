import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { useEventMarks } from '../components/charts/useEventMarks';
import { INSTALL } from '../eventMarks/subject';
import type { EventMark } from '../types';

const event = (id: number, patch: Partial<EventMark>): EventMark =>
  ({
    id,
    category_id: 1,
    title: `E${id}`,
    note: null,
    starts_at: 1000,
    ends_at: null,
    subject_type: 'install',
    subject_key: null,
    subject_name: null,
    hidden: false,
    ...patch,
  }) as EventMark;

describe('a period still going on', () => {
  it('belongs on a graph that begins after it', async () => {
    vi.spyOn(api, 'getEventMarks').mockResolvedValue({
      items: [event(1, {}), event(2, { ongoing: true })],
      total: 2,
    });
    const { result } = renderHook(() =>
      useEventMarks({ from: 50_000, to: 60_000, subject: INSTALL })
    );
    await waitFor(() => expect(result.current.map((e) => e.id)).toEqual([2]));
  });
});
