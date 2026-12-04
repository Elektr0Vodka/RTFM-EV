import type { RawPacket } from '../types';

/**
 * pcapng writer for MeshCore packets, readable by Wireshark with the community
 * MeshCore dissector (github.com/aaronb/wireshark-meshcore).
 *
 * Layout (all little-endian, every block padded to 4 bytes):
 * - one Section Header Block,
 * - one Interface Description Block with link type 147 (DLT_USER0), the link
 *   type that dissector registers on (provisional upstream: it is to be replaced
 *   once an official link type is assigned),
 * - one Enhanced Packet Block per packet, in the given order.
 *
 * Each frame is a 6-byte radio header followed by the raw MeshCore packet:
 * byte 0 header version (0), byte 1 reserved (0), bytes 2-3 header length
 * (uint16, 6), bytes 4-5 SNR x 100 (int16). SNR unknown is written as 0.
 *
 * RTFM-EV stores timestamps in whole seconds, so each packet's time is its
 * stored second (in microseconds); packets within one second keep row order.
 */

/** Link type the MeshCore dissector registers on (DLT_USER0). */
export const PCAPNG_LINKTYPE_MESHCORE = 147;
/** Length of the radio header in front of every frame. */
export const PCAPNG_RADIO_HEADER_LENGTH = 6;

const BLOCK_SHB = 0x0a0d0d0a;
const BLOCK_IDB = 0x00000001;
const BLOCK_EPB = 0x00000006;
const BYTE_ORDER_MAGIC = 0x1a2b3c4d;
const SNAPLEN = 65535;

const SHB_LENGTH = 28;
const IDB_LENGTH = 20;
/** EPB fixed part: type, length, interface, ts high, ts low, captured, original, trailing length. */
const EPB_FIXED_LENGTH = 32;

const pad4 = (n: number) => (n + 3) & ~3;

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/\s+/g, '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function snrCentiDb(snr: number | null): number {
  if (snr == null || !Number.isFinite(snr)) return 0;
  return Math.max(-32768, Math.min(32767, Math.round(snr * 100)));
}

/** Encode packets as a pcapng file (see the module comment for the layout). */
export function buildPacketPcapng(packets: RawPacket[]): Uint8Array<ArrayBuffer> {
  const frames = packets.map((p) => {
    const body = hexToBytes(p.data);
    const frame = new Uint8Array(PCAPNG_RADIO_HEADER_LENGTH + body.length);
    const fv = new DataView(frame.buffer);
    fv.setUint8(0, 0); // header version
    fv.setUint8(1, 0); // reserved
    fv.setUint16(2, PCAPNG_RADIO_HEADER_LENGTH, true);
    fv.setInt16(4, snrCentiDb(p.snr), true);
    frame.set(body, PCAPNG_RADIO_HEADER_LENGTH);
    return frame;
  });

  const total =
    SHB_LENGTH + IDB_LENGTH + frames.reduce((sum, f) => sum + EPB_FIXED_LENGTH + pad4(f.length), 0);
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  let o = 0;

  // Section Header Block, version 1.0, section length unknown (-1).
  view.setUint32(o, BLOCK_SHB, true);
  view.setUint32(o + 4, SHB_LENGTH, true);
  view.setUint32(o + 8, BYTE_ORDER_MAGIC, true);
  view.setUint16(o + 12, 1, true);
  view.setUint16(o + 14, 0, true);
  view.setUint32(o + 16, 0xffffffff, true);
  view.setUint32(o + 20, 0xffffffff, true);
  view.setUint32(o + 24, SHB_LENGTH, true);
  o += SHB_LENGTH;

  // Interface Description Block, no options (timestamp resolution defaults to microseconds).
  view.setUint32(o, BLOCK_IDB, true);
  view.setUint32(o + 4, IDB_LENGTH, true);
  view.setUint16(o + 8, PCAPNG_LINKTYPE_MESHCORE, true);
  view.setUint16(o + 10, 0, true);
  view.setUint32(o + 12, SNAPLEN, true);
  view.setUint32(o + 16, IDB_LENGTH, true);
  o += IDB_LENGTH;

  packets.forEach((p, i) => {
    const frame = frames[i];
    const blockLength = EPB_FIXED_LENGTH + pad4(frame.length);
    // Seconds -> microseconds; below 2^53 for any realistic date, so plain numbers are exact.
    const us = Math.max(0, Math.round(p.timestamp * 1_000_000));
    view.setUint32(o, BLOCK_EPB, true);
    view.setUint32(o + 4, blockLength, true);
    view.setUint32(o + 8, 0, true); // interface id
    view.setUint32(o + 12, Math.floor(us / 0x100000000), true);
    view.setUint32(o + 16, us % 0x100000000, true);
    view.setUint32(o + 20, frame.length, true); // captured length
    view.setUint32(o + 24, frame.length, true); // original length
    out.set(frame, o + 28);
    // Padding bytes are already zero.
    view.setUint32(o + blockLength - 4, blockLength, true);
    o += blockLength;
  });

  return out;
}
