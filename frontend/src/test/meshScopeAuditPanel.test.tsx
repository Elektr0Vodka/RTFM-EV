import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ContactScopeAuditSection } from '../components/ContactScopeAuditSection';
import {
  MeshScopeAuditPanel,
  type RepeaterScopeAudit,
  type ScopeAuditResponse,
} from '../components/MeshScopeAuditPanel';

const { getScopeAudit, getNodeScopeAudit } = vi.hoisted(() => ({
  getScopeAudit: vi.fn(),
  getNodeScopeAudit: vi.fn(),
}));

vi.mock('../api', () => ({
  api: { getScopeAudit, getNodeScopeAudit },
  isAbortError: () => false,
}));

const MAST = 'ab12' + '00'.repeat(30);
const OTHER = 'cd34' + '00'.repeat(30);
const WINDOW = { key: '1h', label: '1h', hours: 1, autoRefresh: false };

function audit(overrides: Partial<RepeaterScopeAudit> = {}): RepeaterScopeAudit {
  return {
    public_key: MAST,
    name: 'Mast',
    status: 'mismatch',
    source: 'cli',
    fetched_at: 1_699_990_000,
    truncated: false,
    declared: [
      { name: '*', flood_allowed: true, is_home: false, copies: 0, known: true },
      { name: 'nl', flood_allowed: true, is_home: true, copies: 3, known: true },
      { name: 'be', flood_allowed: true, is_home: false, copies: 0, known: true },
    ],
    observed: [
      {
        name: 'nl',
        copies: 3,
        packets: 2,
        last_seen: 1_700_000_000,
        declared: true,
        blocked: false,
      },
      {
        name: 'de',
        copies: 1,
        packets: 1,
        last_seen: 1_700_000_000,
        declared: false,
        blocked: false,
      },
    ],
    copies: 5,
    unknown_copies: 1,
    unknown_share: 0.2,
    last_seen: 1_700_000_000,
    declared_not_seen: ['be'],
    seen_not_declared: ['de'],
    not_checkable: [],
    ...overrides,
  };
}

const UNKNOWN = audit({
  public_key: OTHER,
  name: 'Other',
  status: 'unknown',
  source: null,
  fetched_at: null,
  declared: [],
  declared_not_seen: [],
  seen_not_declared: [],
});

function response(overrides: Partial<ScopeAuditResponse> = {}): ScopeAuditResponse {
  return {
    start_ts: 1_699_996_400,
    end_ts: 1_700_000_000,
    min_hash: 2,
    raw_since: 1_699_990_000,
    known_regions: 3,
    declared_repeaters: 1,
    totals: {
      scanned_copies: 12,
      attributed_copies: 10,
      ambiguous_copies: 1,
      unattributed_copies: 1,
      wildcard_copies: 0,
      missing_packet_copies: 0,
    },
    repeaters: [audit(), UNKNOWN],
    ...overrides,
  };
}

beforeEach(() => {
  getScopeAudit.mockReset();
  getNodeScopeAudit.mockReset();
});

describe('MeshScopeAuditPanel', () => {
  it('lists repeaters with a list, flags mismatches, hides unknown ones until asked', async () => {
    getScopeAudit.mockResolvedValue(response());
    const onOpenNode = vi.fn();
    render(<MeshScopeAuditPanel selectedWindow={WINDOW} refreshKey={0} onOpenNode={onOpenNode} />);

    const table = await screen.findByTestId('scope-audit-table');
    expect(getScopeAudit).toHaveBeenCalledWith(
      { startTs: expect.any(Number), endTs: expect.any(Number) },
      expect.anything()
    );
    expect(within(table).getByText('Mismatch')).toBeInTheDocument();
    expect(within(table).queryByText('Other')).not.toBeInTheDocument();
    expect(within(table).getByText('be')).toHaveAttribute(
      'title',
      'Declared, but never heard from this repeater in this window'
    );
    expect(within(table).getByText('de').title).toMatch(/does not declare/);
    expect(within(table).getByText('20%')).toBeInTheDocument();

    await userEvent.click(screen.getByTestId('scope-audit-show-unknown'));
    expect(within(table).getByText('Other')).toBeInTheDocument();
    expect(within(table).getByText('No list')).toBeInTheDocument();

    await userEvent.click(within(table).getByRole('button', { name: 'Mast' }));
    expect(onOpenNode).toHaveBeenCalledWith(MAST, 'Mast');
  });

  it('explains how lists get here when none is stored, and warns about empty Known Regions', async () => {
    getScopeAudit.mockResolvedValue(
      response({ declared_repeaters: 0, known_regions: 0, repeaters: [UNKNOWN] })
    );
    render(<MeshScopeAuditPanel selectedWindow={WINDOW} refreshKey={0} />);
    expect(await screen.findByTestId('scope-audit-empty')).toHaveTextContent(
      /No repeater has a stored region list yet/
    );
    expect(screen.getByTestId('scope-audit-no-known')).toBeInTheDocument();
  });
});

describe('ContactScopeAuditSection', () => {
  it('shows "No list" for a repeater without a stored answer', async () => {
    getNodeScopeAudit.mockResolvedValue({
      start_ts: 1,
      end_ts: 2,
      min_hash: 2,
      raw_since: null,
      known_regions: 3,
      audit: UNKNOWN,
    });
    render(<ContactScopeAuditSection publicKey={OTHER} />);
    const section = await screen.findByTestId('contact-scope-audit');
    expect(within(section).getByTestId('scope-status')).toHaveTextContent('No list');
    expect(section).toHaveTextContent(/No region list stored for this repeater/);
    expect(getNodeScopeAudit).toHaveBeenCalledWith(OTHER, expect.anything());
  });

  it('shows the declared and heard regions with the flags', async () => {
    getNodeScopeAudit.mockResolvedValue({
      start_ts: 1,
      end_ts: 2,
      min_hash: 2,
      raw_since: 1,
      known_regions: 3,
      audit: audit(),
    });
    render(<ContactScopeAuditSection publicKey={MAST} />);
    const section = await screen.findByTestId('contact-scope-audit');
    expect(section).toHaveTextContent('Declared but never heard: be');
    expect(section).toHaveTextContent('Heard but not declared: de');
    expect(section).toHaveTextContent('Unknown scope: 20% (1 of 5 copies)');
    expect(section).toHaveTextContent(/List from .* \(admin\)/);
  });
});
