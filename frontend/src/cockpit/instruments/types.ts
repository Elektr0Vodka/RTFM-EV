import type { CockpitState } from '../data/cockpitState';
import type { PacketKind } from '../data/packetKinds';
import type { SlotSize } from './slots';

/**
 * What an instrument is. It draws on a 2D canvas that the cabin shows as the
 * glass of a screen, from a snapshot of what the app knows. It never touches
 * the scene, the network or the radio.
 *
 * The catalogue (`catalogue.ts`) lists the instruments; a setup says which one
 * stands in which slot. Phase 1 has a fixed setup; the editor of phase 2
 * changes the setup, not this interface.
 */

/** Words on the glass. Every one is a key of the locale files. */
export type CockpitLabel =
  | 'cockpit_i_scope_unknown'
  | 'cockpit_i_scope_no_position'
  | 'cockpit_i_radio'
  | 'cockpit_i_radio_noise'
  | 'cockpit_i_radio_signal'
  | 'cockpit_i_radio_airtime'
  | 'cockpit_i_radio_battery'
  | 'cockpit_i_radio_lost'
  | 'cockpit_i_radio_lost_for'
  | 'cockpit_i_radio_engines'
  | 'cockpit_i_chat'
  | 'cockpit_i_chat_hidden'
  | 'cockpit_i_chat_channels'
  | 'cockpit_i_chat_direct'
  | 'cockpit_i_chat_mention'
  | 'cockpit_i_chat_last'
  | 'cockpit_i_chat_quiet'
  | 'cockpit_i_chat_direct_new'
  | 'cockpit_i_chat_lockdown'
  | 'cockpit_i_chat_distress'
  | 'cockpit_i_chat_distress_from'
  | 'cockpit_i_speed_unit'
  | 'cockpit_i_speed_no_radio'
  | 'cockpit_i_kind_advert'
  | 'cockpit_i_kind_channel'
  | 'cockpit_i_kind_direct'
  | 'cockpit_i_kind_request'
  | 'cockpit_i_kind_other'
  | 'cockpit_i_facts_next'
  | 'cockpit_i_facts_here'
  | 'cockpit_i_facts_last'
  | 'cockpit_i_facts_cruising'
  | 'cockpit_i_facts_heard'
  | 'cockpit_i_facts_hops'
  | 'cockpit_i_facts_direct'
  | 'cockpit_i_facts_signal'
  | 'cockpit_i_facts_guessed'
  | 'cockpit_i_role_companion'
  | 'cockpit_i_role_repeater'
  | 'cockpit_i_role_room'
  | 'cockpit_i_role_sensor'
  | 'cockpit_i_role_other'
  | 'cockpit_i_watch'
  | 'cockpit_i_watch_silent'
  | 'cockpit_i_watch_battery'
  | 'cockpit_i_watch_snr'
  | 'cockpit_i_clock'
  | 'cockpit_i_clock_radio_up'
  | 'cockpit_i_clock_radio_down'
  | 'cockpit_i_text'
  | 'cockpit_i_text_empty'
  | 'cockpit_i_kinds'
  | 'cockpit_i_protection'
  | 'cockpit_i_protection_guard'
  | 'cockpit_i_protection_on'
  | 'cockpit_i_protection_off'
  | 'cockpit_i_protection_lockdown'
  | 'cockpit_i_protection_unknown'
  | 'cockpit_i_watches'
  | 'cockpit_i_watches_quiet'
  | 'cockpit_i_watches_unknown'
  | 'cockpit_i_cabin'
  | 'cockpit_i_standby';

export type LabelFn = (key: CockpitLabel, vars?: Record<string, string | number>) => string;

/** Colours and type as CSS, made from the cockpit's palette. */
export interface InstrumentStyle {
  glow: string;
  glowDim: string;
  /** The glow colour at an alpha, for fills and halos. */
  glowAt: (alpha: number) => string;
  screen: string;
  screenLine: string;
  caution: string;
  danger: string;
  good: string;
  kinds: Record<PacketKind, string>;
  /** Font family for text on the glass. */
  font: string;
}

export interface InstrumentFrame {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  size: SlotSize;
  style: InstrumentStyle;
  state: CockpitState;
  label: LabelFn;
  /** The window is small: draw less, and draw it larger. */
  compact: boolean;
  /** The line the user gave this slot, for the text instrument. */
  text?: string;
}

/** A steady colour round the glass. */
export type InstrumentAlert = 'none' | 'caution' | 'danger';

export interface Instrument {
  draw(frame: InstrumentFrame): void;
  /** The alert this instrument stands for right now. */
  alert?(state: CockpitState): InstrumentAlert;
  /**
   * A value that changes when the instrument shows something new worth a look
   * (the pilot glances at it). Leave out for one that changes all the time.
   */
  news?(state: CockpitState): string | number;
  dispose?(): void;
}

export interface InstrumentDef {
  id: string;
  /** Its name in the catalogue (a locale key). */
  nameKey: string;
  /** The slot sizes it can be drawn at. */
  fits: readonly SlotSize[];
  /** The shape of the window it wants. */
  face: 'rect' | 'round';
  /** It is redrawn no more often than this. Never under `MIN_REDRAW_MS`. */
  intervalMs: number;
  create(): Instrument;
}

/**
 * No instrument redraws more than three times a second, so nothing on a
 * screen can change brightness faster than that.
 */
export const MIN_REDRAW_MS = 334;
