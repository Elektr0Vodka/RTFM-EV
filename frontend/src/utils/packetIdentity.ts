/**
 * The part of a frame that is the same in every copy of a packet: its type and its
 * payload, for a trace also the path byte. The server hashes the same bytes
 * (`packet_identity_digest`). Null when the frame is not a whole packet.
 */
export function packetIdentity(frameHex: string): string | null {
  const byte = (index: number) => parseInt(frameHex.slice(index * 2, index * 2 + 2), 16);
  const header = byte(0);
  const route = header & 0x03;
  const type = (header >> 2) & 0x0f;
  const pathAt = route === 0 || route === 3 ? 5 : 1; // after the transport codes
  const pathByte = byte(pathAt);
  if (Number.isNaN(header) || Number.isNaN(pathByte)) return null;
  const pathLength = (pathByte & 0x3f) * ((pathByte >> 6) + 1);
  const payload = frameHex.slice((pathAt + 1 + pathLength) * 2).toLowerCase();
  if (payload === '') return null;
  return `${type}:${type === 9 ? pathByte : ''}:${payload}`;
}
