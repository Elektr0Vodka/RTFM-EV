import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { ContactAvatar } from '../components/ContactAvatar';
import { CONTACT_TYPE_REPEATER, CONTACT_TYPE_ROOM } from '../types';

// Emoji glyphs depend on the OS emoji font; 🛜 (Unicode 15) rendered as a
// missing-glyph box on older systems (issue #63). Repeater and room avatars
// must be font-independent SVG icons.
describe('ContactAvatar', () => {
  it('renders an SVG icon, not an emoji, for repeaters', () => {
    const { container } = render(
      <ContactAvatar name="Some Repeater" publicKey="abc123" contactType={CONTACT_TYPE_REPEATER} />
    );
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.textContent).toBe('');
  });

  it('renders an SVG icon, not an emoji, for room servers', () => {
    const { container } = render(
      <ContactAvatar name="Ops Board" publicKey="abc123" contactType={CONTACT_TYPE_ROOM} />
    );
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.textContent).toBe('');
  });

  it('renders initials text for other contacts', () => {
    const { container } = render(<ContactAvatar name="Jane Smith" publicKey="abc123" />);
    expect(container.querySelector('svg')).toBeNull();
    expect(container.textContent).toBe('JS');
  });
});

// Hooks for the MCEU look (themes-mceu.css): a square, a fill from the theme's
// eight and a ring in the role colour. Other themes read none of them.
describe('ContactAvatar hooks', () => {
  const avatar = (node: HTMLElement) =>
    node.querySelector<HTMLElement>('[data-slot="contact-avatar"]')!;

  it.each([
    [1, 'client'],
    [CONTACT_TYPE_REPEATER, 'repeater'],
    [CONTACT_TYPE_ROOM, 'room'],
    [4, 'sensor'],
    [0, 'unknown'],
    [undefined, 'unknown'],
  ])('marks contact type %s as %s', (contactType, role) => {
    const { container } = render(
      <ContactAvatar name="Jane" publicKey="abc123" contactType={contactType} />
    );
    expect(avatar(container).dataset.role).toBe(role);
  });

  it('takes the ring from roleType without changing what is drawn', () => {
    const { container } = render(
      <ContactAvatar name="Jane Smith" publicKey="abc123" roleType={CONTACT_TYPE_REPEATER} />
    );
    expect(avatar(container).dataset.role).toBe('repeater');
    expect(container.textContent).toBe('JS');
    expect(container.querySelector('svg')).toBeNull();
  });

  it('keeps one of eight fill slots per key', () => {
    const slots = new Set<string>();
    for (let i = 0; i < 64; i++) {
      const { container, unmount } = render(<ContactAvatar name="n" publicKey={`key-${i}`} />);
      slots.add(avatar(container).dataset.avSlot!);
      unmount();
    }
    expect([...slots].sort()).toEqual(['0', '1', '2', '3', '4', '5', '6', '7']);
  });

  it('marks small avatars, which get a thinner ring', () => {
    const { container } = render(<ContactAvatar name="n" publicKey="abc" size={20} />);
    expect(avatar(container).dataset.avSize).toBe('small');
    const large = render(<ContactAvatar name="n" publicKey="abc" size={28} />);
    expect(avatar(large.container).dataset.avSize).toBeUndefined();
  });

  it('keeps the round shape and the inline colours for the other themes', () => {
    const { container } = render(<ContactAvatar name="Jane" publicKey="abc123" />);
    expect(avatar(container).classList.contains('rounded-full')).toBe(true);
    expect(avatar(container).style.background).not.toBe('');
  });
});
