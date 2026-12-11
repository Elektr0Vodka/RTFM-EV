import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  PerfDatabase,
  PerfHealthStrip,
  PerfLogs,
  PerfOutputs,
  PerfPacketTypes,
  PerfPipeline,
  PerfRadio,
  PerfRoutes,
  PerfStalls,
  PerfTasks,
  PerfTiles,
} from '../components/performance/PerfSections';
import type { PerfPoint, PerfSnapshot, PerfSummary } from '../components/performance/perfTypes';

const NOW = Math.floor(Date.now() / 1000);
const EMPTY: PerfSummary = { count: 0, p50: null, p95: null, max: null, avg: null };
const SOME: PerfSummary = { count: 10, p50: 1.2, p95: 4.1, max: 12, avg: 1.5 };

function snapshot(overrides: Partial<PerfSnapshot> = {}): PerfSnapshot {
  return {
    generated_at: NOW,
    health: {
      state: 'degraded',
      reasons: [{ key: 'loop_overdue', detail: 'bot_list_refresh', severity: 'degraded' }],
    },
    process: {
      pid: 1,
      python: '3.13.1',
      platform: 'Linux',
      started_at: NOW - 3600,
      uptime_s: 3600,
      cpu_percent: 7.4,
      cpu_seconds: 120,
      rss_mb: 186,
      threads: 23,
      fds: 141,
      load1: 0.42,
      host_cores: 4,
      host_mem_mb: 7800,
      mem_limit_mb: 512,
    },
    latest: null,
    loop: {
      lag: SOME,
      stalls: [
        {
          at: NOW - 60,
          duration_ms: 212,
          task: 'Task-7 (_loop)',
          stack: ['app/services/retention_pruner.py:42 in prune_once'],
        },
      ],
      stalls_last_hour: 1,
    },
    tasks: [
      {
        name: 'bot_list_refresh',
        state: 'overdue',
        every_s: 21600,
        running_since: null,
        last_start: NOW - 50000,
        last_duration_ms: 2400,
        p95_ms: 2400,
        runs: 3,
        errors: 1,
        last_error: 'TimeoutError: fetch',
        last_error_at: NOW - 50000,
        hourly: Array.from({ length: 24 }, () => ({ runs: 0, errors: 0, max_ms: null })),
      },
    ],
    asyncio_tasks: [{ name: 'Sampler._run', count: 1 }],
    pipeline: {
      per_minute: { received: 38, duplicate: 4, decrypted: 31, undecrypted: 7, malformed: 0 },
      total_received: 1000,
      stages: { parse: SOME, store: SOME, process: SOME, broadcast: SOME, total: SOME },
      by_type: [{ type: 'ADVERT', count: 500, avg_process_ms: 2.1 }],
      oldest_undecrypted: null,
    },
    database: {
      calls_per_minute: 412,
      read: { hold: SOME, wait: EMPTY },
      write: { hold: SOME, wait: SOME },
      slowest: [
        {
          caller: 'RawPacketRepository.create',
          kind: 'write',
          calls_last_hour: 2280,
          p95_ms: 9,
          max_ms: 40,
          wait_p95_ms: 1,
          errors: 0,
        },
      ],
      file_mb: 1840,
      wal_mb: 12,
      readers: 3,
      readers_busy: 1,
    },
    radio: {
      connected: true,
      desired: true,
      connection_info: 'Serial: /dev/ttyUSB0',
      hold: SOME,
      ops: [],
      errors: 0,
      reconnects: { attempts: 0, ok: 0 },
      last_reconnect_at: null,
    },
    outputs: {
      modules: [],
      websocket_clients: 2,
      tak_stream: { enabled: false, host: null, port: null, clients: 0 },
      push_subscriptions: 0,
    },
    routes: { all: SOME, routes: [] },
    logs: [
      {
        ts: NOW - 30,
        level: 'WARNING',
        logger: 'app.radio',
        message: 'radio command get_contacts took 1.94 s',
      },
    ],
    ...overrides,
  };
}

function withRows(over: Partial<PerfSnapshot>) {
  return snapshot(over);
}

describe('PerfHealthStrip', () => {
  it('names the first reason and counts the rest', () => {
    render(
      <PerfHealthStrip
        snap={withRows({
          health: {
            state: 'degraded',
            reasons: [
              { key: 'loop_overdue', detail: 'bot_list_refresh', severity: 'degraded' },
              { key: 'loop_overdue', detail: 'other_loop', severity: 'degraded' },
            ],
          },
        })}
      />
    );
    expect(screen.getByText(/bot_list_refresh is overdue/)).toBeInTheDocument();
    expect(screen.getByText(/1 more/)).toBeInTheDocument();
    expect(screen.getByText('3.13.1 · Linux')).toBeInTheDocument();
  });

  it('just says healthy when nothing is wrong', () => {
    render(<PerfHealthStrip snap={withRows({ health: { state: 'ok', reasons: [] } })} />);
    expect(screen.getByText('Healthy')).toBeInTheDocument();
  });
});

describe('PerfTiles', () => {
  it('shows one tile per measure, also with no history yet', () => {
    render(<PerfTiles snap={snapshot()} points={[] as PerfPoint[]} />);
    expect(screen.getByText('Process CPU')).toBeInTheDocument();
    expect(screen.getByText('bot_list_refresh')).toBeInTheDocument();
  });
});

describe('PerfPipeline and packet types', () => {
  it('shows the stages with counts per minute', () => {
    render(<PerfPipeline snap={snapshot()} />);
    expect(screen.getByText('Packet pipeline')).toBeInTheDocument();
    expect(screen.getByText('38')).toBeInTheDocument();
  });

  it('lists packet types, or says nothing was measured', () => {
    const first = render(<PerfPacketTypes snap={snapshot()} />);
    expect(screen.getByText('ADVERT')).toBeInTheDocument();
    first.unmount();
    const base = snapshot();
    render(<PerfPacketTypes snap={{ ...base, pipeline: { ...base.pipeline, by_type: [] } }} />);
    expect(screen.getByText('Nothing measured yet.')).toBeInTheDocument();
  });
});

describe('PerfTasks', () => {
  it('shows the loops with their state and counts the overdue ones', () => {
    render(<PerfTasks snap={snapshot()} />);
    const row = screen.getByText('bot_list_refresh').closest('tr') as HTMLElement;
    expect(within(row).getByText('3')).toBeInTheDocument();
    expect(within(row).getByText('1')).toBeInTheDocument();
    expect(row).toHaveAttribute('title', 'TimeoutError: fetch');
    // Error text under the table only in the full view.
    expect(screen.queryByText(/bot_list_refresh: TimeoutError/)).not.toBeInTheDocument();
  });

  it('adds the last error of each failing loop in the full view', () => {
    render(<PerfTasks snap={snapshot()} full />);
    expect(screen.getByText(/bot_list_refresh: TimeoutError: fetch/)).toBeInTheDocument();
  });

  it('says so when no loop has run', () => {
    render(<PerfTasks snap={withRows({ tasks: [] })} />);
    expect(screen.getByText('No background loop has run yet.')).toBeInTheDocument();
  });

  it('marks a loop that is running right now', () => {
    const base = snapshot();
    render(
      <PerfTasks
        snap={withRows({
          tasks: [{ ...base.tasks[0], state: 'running', running_since: NOW - 2 }],
        })}
      />
    );
    expect(screen.getByText('running now')).toBeInTheDocument();
  });
});

describe('PerfStalls', () => {
  it('shows the stack of a stall, first frame first', () => {
    render(<PerfStalls snap={snapshot()} />);
    expect(screen.getByText('Task-7 (_loop)')).toBeInTheDocument();
    expect(screen.getByText(/retention_pruner.py:42/)).toBeInTheDocument();
  });

  it('says when a stall was too short to catch, and when there were none', () => {
    const base = snapshot();
    const first = render(
      <PerfStalls
        snap={withRows({ loop: { ...base.loop, stalls: [{ ...base.loop.stalls[0], stack: [] }] } })}
      />
    );
    expect(screen.getByText('Too short to catch what was running.')).toBeInTheDocument();
    first.unmount();
    render(<PerfStalls snap={withRows({ loop: { ...base.loop, stalls: [] } })} />);
    expect(screen.getByText(/No stall of 100 ms or more/)).toBeInTheDocument();
  });

  it('honours the row limit', () => {
    const base = snapshot();
    const stall = base.loop.stalls[0];
    render(
      <PerfStalls
        limit={1}
        snap={withRows({
          loop: {
            ...base.loop,
            stalls: [stall, { ...stall, at: NOW - 90, task: 'Task-8 (second)' }],
          },
        })}
      />
    );
    expect(screen.getByText('Task-7 (_loop)')).toBeInTheDocument();
    expect(screen.queryByText('Task-8 (second)')).not.toBeInTheDocument();
  });
});

describe('PerfDatabase', () => {
  it('shows file sizes and the slowest callers', () => {
    render(<PerfDatabase snap={snapshot()} />);
    expect(screen.getByText('RawPacketRepository.create')).toBeInTheDocument();
    expect(screen.getByText('2,280')).toBeInTheDocument();
  });
});

describe('PerfOutputs', () => {
  it('lists modules with their errors plus the built-in outputs', () => {
    const base = snapshot();
    render(
      <PerfOutputs
        snap={withRows({
          outputs: {
            ...base.outputs,
            modules: [
              {
                id: 'm1',
                name: 'Home broker',
                type: 'mqtt_private',
                status: 'connected',
                sent_last_hour: 12,
                p95_ms: 30,
                timeouts: 1,
                errors: 2,
                last_error: 'auth failed',
              },
            ],
          } as PerfSnapshot['outputs'],
        })}
      />
    );
    const row = screen.getByText('Home broker').closest('tr') as HTMLElement;
    expect(within(row).getByText('3')).toBeInTheDocument();
    expect(screen.getByText('Home broker: auth failed')).toBeInTheDocument();
    expect(screen.getByText('2 clients')).toBeInTheDocument();
    expect(screen.getByText('off')).toBeInTheDocument();
  });
});

describe('PerfRoutes', () => {
  it('says nothing was measured with no routes, otherwise lists them', () => {
    const first = render(<PerfRoutes snap={snapshot()} />);
    expect(screen.getByText('Nothing measured yet.')).toBeInTheDocument();
    first.unmount();
    render(
      <PerfRoutes
        snap={withRows({
          routes: {
            all: SOME,
            routes: [
              { route: 'GET /api/contacts', calls: 1500, p50_ms: 3, p95_ms: 12, errors_5xx: 2 },
            ],
          } as PerfSnapshot['routes'],
        })}
      />
    );
    expect(screen.getByText('GET /api/contacts')).toBeInTheDocument();
    expect(screen.getByText('1,500')).toBeInTheDocument();
  });
});

describe('PerfRadio', () => {
  it('names the connection and says the radio is idle with an empty queue', () => {
    const base = snapshot();
    render(
      <PerfRadio
        snap={withRows({
          radio: { ...base.radio, queue: { holder: null, waiting: [] } },
        })}
      />
    );
    expect(screen.getByText('Serial: /dev/ttyUSB0')).toBeInTheDocument();
    expect(screen.getByText('Nothing measured yet.')).toBeInTheDocument();
  });

  it('shows who holds the radio and who waits, in order', () => {
    const base = snapshot();
    render(
      <PerfRadio
        snap={withRows({
          radio: {
            ...base.radio,
            queue: {
              holder: { name: 'get_contacts', held_ms: 1200 },
              waiting: [
                { name: 'send_msg', waited_ms: 300 },
                { name: 'get_bat', waited_ms: 100 },
              ],
            },
          },
        })}
      />
    );
    expect(screen.getByText('get_contacts')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items.findIndex((x) => x?.includes('send_msg'))).toBeLessThan(
      items.findIndex((x) => x?.includes('get_bat'))
    );
  });

  it('tells a disconnected radio from a paused one', () => {
    const base = snapshot();
    const first = render(
      <PerfRadio snap={withRows({ radio: { ...base.radio, connected: false, desired: true } })} />
    );
    expect(screen.getByText(/disconnected/i)).toBeInTheDocument();
    first.unmount();
    render(
      <PerfRadio snap={withRows({ radio: { ...base.radio, connected: false, desired: false } })} />
    );
    expect(screen.getByText(/paused/i)).toBeInTheDocument();
  });
});

describe('PerfLogs', () => {
  it('shows warnings with level and message, or says there are none', () => {
    const first = render(<PerfLogs snap={snapshot()} />);
    expect(screen.getByText('WARNING')).toBeInTheDocument();
    expect(screen.getByText('radio command get_contacts took 1.94 s')).toBeInTheDocument();
    first.unmount();
    render(<PerfLogs snap={withRows({ logs: [] })} />);
    expect(screen.getByText('No warnings since start.')).toBeInTheDocument();
  });
});
