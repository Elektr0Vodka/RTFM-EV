import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import {
  HostRepeaterFlowRules,
  HostRepeaterKeyRules,
} from '../components/settings/hostRepeater/HostRepeaterNodeRules';
import { FLOW_DEFAULTS } from '../filterTemplates/filterTemplates';
import type { Contact, HostRepeaterSettings } from '../types';

const HANDHELD = 'a1b2c3d4e5f60718' + '9'.repeat(48);
const contacts = [{ type: 1, name: 'Handheld', public_key: HANDHELD } as Contact];

function setup(initial: Partial<HostRepeaterSettings> = {}) {
  let latest = {
    filter_keys: [],
    filter_flow: false,
    filter_flow_direct: false,
    filter_flow_acl: 4,
    filter_flow_classes: FLOW_DEFAULTS,
    filter_sweep_targets: 0,
    filter_sweep_minutes: 60,
    filter_dead_requests: 0,
    filter_dead_minutes: 10,
    ...initial,
  } as unknown as HostRepeaterSettings;
  function Harness() {
    const [draft, setDraft] = useState(latest);
    const set = (patch: Partial<HostRepeaterSettings>) => {
      latest = { ...latest, ...patch };
      setDraft(latest);
    };
    return (
      <>
        <HostRepeaterKeyRules draft={draft} set={set} contacts={contacts} />
        <HostRepeaterFlowRules draft={draft} set={set} />
      </>
    );
  }
  render(<Harness />);
  return () => latest;
}

const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const add = () => screen.getByRole('button', { name: 'Add' });

describe('rules by public key', () => {
  it('takes a whole key, keeps its first 16 digits and names the contact', () => {
    const current = setup();
    type('Public key, or its start', HANDHELD);
    fireEvent.click(add());
    expect(current().filter_keys).toEqual([{ prefix: 'A1B2C3D4E5F60718', secs: 0 }]);
    expect(screen.getByRole('listitem')).toHaveTextContent('A1B2C3D4E5F60718 Handheldblock');
  });

  it('accepts a node that is not a contact, and says so', () => {
    const current = setup();
    type('Public key, or its start', 'deadbeef');
    type('Seconds (0 = block)', '60');
    fireEvent.click(add());
    expect(current().filter_keys).toEqual([{ prefix: 'DEADBEEF', secs: 60 }]);
    expect(screen.getByRole('listitem')).toHaveTextContent('(not in your contacts)one per 60 s');
    fireEvent.click(screen.getByRole('button', { name: 'Remove the rule for DEADBEEF' }));
    expect(current().filter_keys).toEqual([]);
  });

  it.each([
    ['A1B2C3', '0'],
    ['A1B2C3D4E', '0'],
    ['A1B2C3D4E5F6071899', '0'],
    ['nothexxx', '0'],
    ['DEADBEEF', '65536'],
    ['DEADBEEF', ''],
    ['c0ffee00', '0'],
  ])('does not add %s with %s seconds', (key, secs) => {
    setup({ filter_keys: [{ prefix: 'C0FFEE00', secs: 5 }] });
    type('Public key, or its start', key);
    type('Seconds (0 = block)', secs);
    expect(add()).toBeDisabled();
  });
});

describe('checks per conversation', () => {
  it('shows the budgets once the limit is on, and changes one of them', () => {
    const current = setup();
    expect(screen.queryByLabelText('Logins: In a row')).toBeNull();
    fireEvent.click(screen.getByLabelText('Limit per conversation'));
    type('Logins: In a row', '2');
    expect(current().filter_flow).toBe(true);
    expect(current().filter_flow_classes).toEqual({
      ...FLOW_DEFAULTS,
      anon: { burst: 2, secs: 150 },
    });
  });

  it('offers direct packets only where they matter, and the periods once a check is on', () => {
    const current = setup();
    expect(screen.queryByLabelText('Also check direct packets')).toBeNull();
    type('Nodes one key may log in to (0 = off)', '3');
    type('Within (minutes)', '30');
    fireEvent.click(screen.getByLabelText('Also check direct packets'));
    type('Requests without an answer (0 = off)', '5');
    type('Then one per (minutes)', '20');
    expect(current()).toMatchObject({
      filter_flow: false,
      filter_flow_direct: true,
      filter_sweep_targets: 3,
      filter_sweep_minutes: 30,
      filter_dead_requests: 5,
      filter_dead_minutes: 20,
    });
  });

  it('leaves no empty number behind in a field that is hidden again', () => {
    const current = setup({ filter_flow: true, filter_sweep_targets: 3, filter_dead_requests: 5 });
    type('Logins: In a row', '');
    type('Logins: Refill (s)', '90');
    type('Budget for your contacts (times)', '');
    type('Within (minutes)', '');
    type('Then one per (minutes)', '');
    // Still visible: the user can see what Save objects to.
    expect(current().filter_flow_classes.anon.burst).toBeNaN();
    fireEvent.click(screen.getByLabelText('Limit per conversation'));
    type('Nodes one key may log in to (0 = off)', '0');
    type('Requests without an answer (0 = off)', '0');
    expect(current()).toMatchObject({
      filter_flow: false,
      filter_flow_acl: 4,
      filter_flow_classes: { ...FLOW_DEFAULTS, anon: { burst: 4, secs: 90 } },
      filter_sweep_minutes: 60,
      filter_dead_minutes: 10,
    });
  });

  it('warns about ordinary traffic and says which contacts are left out', () => {
    setup();
    expect(screen.getByText(/Try these checks in dry-run first/)).toBeInTheDocument();
    expect(screen.getByText(/only those from a contact/)).toBeInTheDocument();
    expect(screen.getByText(/while RTFM-EV knows only part of its key/)).toBeInTheDocument();
    expect(screen.getByText(/A rule works on adverts and logins/)).toBeInTheDocument();
  });
});
