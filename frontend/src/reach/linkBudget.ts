// Reach forecast: the link budget. Pure and unit-tested.
//
// Sensitivity of a LoRa receiver from its settings:
//   S = -174 + 10 log10(BW_Hz) + NF + SNR_min(SF)   (dBm)
// Sources, read 2026-12-11 (text extracted from the PDFs):
// - -174 dBm/Hz = 10 log10(k T 1000) at T = 293 K, and the "typical 6 dB noise
//   figure of the receiver architecture": Semtech AN1200.22 "LoRa Modulation
//   Basics", Revision 2, May 2015, section 4.2.
// - SNR_min per SF: Semtech SX1261/2 datasheet DS.SX1261-2.W.APP Rev. 1.2,
//   Table 6-1 "Range of Spreading Factors", "Typical LoRa Demodulator SNR":
//   SF5 -2.5, SF6 -5, SF7 -7.5, SF8 -10, SF9 -12.5, SF10 -15, SF11 -17.5,
//   SF12 -20 dB.
// - Check against the same datasheet, Table 3-8 (RX boosted gain): SF7 / 125 kHz
//   -124 dBm (formula -124.5), SF12 / 125 kHz -137 (-137.0), SF7 / 250 kHz -121
//   (-121.5), SF12 / 250 kHz -134 (-134.0). The unit tests pin these.
// - Coding rate does not change sensitivity in this model ("The FEC does not
//   provide any significant increase in sensitivity", Semtech LoRa FAQ).
//
// Received level: P_rx = P_tx + G_tx - L_tx + G_rx - L_rx - path loss.
// Margin: P_rx - S. The bands use fixed thresholds (see REACH_BANDS).

export const THERMAL_NOISE_DBM_PER_HZ = -174;
export const RECEIVER_NOISE_FIGURE_DB = 6;

/** SX1261/2 Table 6-1, typical demodulator SNR in dB per spreading factor. */
export const DEMOD_SNR_DB: Readonly<Record<number, number>> = {
  5: -2.5,
  6: -5,
  7: -7.5,
  8: -10,
  9: -12.5,
  10: -15,
  11: -17.5,
  12: -20,
};

export const MIN_SF = 5;
export const MAX_SF = 12;

/** Receiver sensitivity in dBm for a spreading factor and a bandwidth in kHz. */
export function sensitivityDbm(sf: number, bwKhz: number): number {
  const snr = DEMOD_SNR_DB[Math.round(sf)];
  if (snr === undefined || !(bwKhz > 0)) return NaN;
  return THERMAL_NOISE_DBM_PER_HZ + 10 * Math.log10(bwKhz * 1000) + RECEIVER_NOISE_FIGURE_DB + snr;
}

/** The power side of the budget; path loss comes from the sweep. */
export interface PowerParams {
  txPowerDbm: number;
  txGainDbi: number;
  txCableLossDb: number;
  rxGainDbi: number;
  rxCableLossDb: number;
}

/** Everything the path loss is compared with: P_tx + gains - cable losses - S. */
export function budgetDb(power: PowerParams, sensitivity: number): number {
  return (
    power.txPowerDbm +
    power.txGainDbi -
    power.txCableLossDb +
    power.rxGainDbi -
    power.rxCableLossDb -
    sensitivity
  );
}

export function receivedDbm(power: PowerParams, pathLossDb: number): number {
  return (
    power.txPowerDbm +
    power.txGainDbi -
    power.txCableLossDb +
    power.rxGainDbi -
    power.rxCableLossDb -
    pathLossDb
  );
}

export type ReachBand = 'good' | 'fair' | 'weak' | 'out';

/**
 * Lower edge of each band in dB of margin. "good" leaves 10 dB for what the
 * model does not see (body, antenna placement, fading).
 */
export const REACH_BANDS: ReadonlyArray<{ band: Exclude<ReachBand, 'out'>; minDb: number }> = [
  { band: 'good', minDb: 10 },
  { band: 'fair', minDb: 5 },
  { band: 'weak', minDb: 0 },
];

export function bandForMargin(marginDb: number): ReachBand {
  if (!Number.isFinite(marginDb)) return 'out';
  for (const b of REACH_BANDS) if (marginDb >= b.minDb) return b.band;
  return 'out';
}
