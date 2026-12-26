// Sim clock helpers. Sim time is whole seconds since SIM_EPOCH; it only moves
// when the tick loop runs, never from the wall clock.

/** 2026-03-02T09:00:00Z: a Monday morning at the startup. */
export const SIM_EPOCH_MS = Date.UTC(2026, 2, 2, 9, 0, 0);

/** RFC 3339 timestamp for a sim time, as in `-o yaml`. */
export function toRfc3339(simSeconds: number): string {
  return new Date(SIM_EPOCH_MS + simSeconds * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Parse an RFC 3339 timestamp back to sim seconds (used when applying YAML that contains timestamps). */
export function fromRfc3339(ts: string): number | undefined {
  const ms = Date.parse(ts);
  if (Number.isNaN(ms)) return undefined;
  return Math.round((ms - SIM_EPOCH_MS) / 1000);
}

/**
 * kubectl's age formatting (k8s.io/apimachinery duration.HumanDuration):
 * 0-119s → "Ns"; <10m → "MmSs" (seconds dropped when zero); <3h → "Mm";
 * <8h → "HhMm"; <48h → "Hh"; <8d → "DdHh"; <2y → "Dd"; then years.
 */
export function humanDuration(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  if (seconds < 60 * 2) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 10) {
    const s = seconds % 60;
    return s === 0 ? `${minutes}m` : `${minutes}m${s}s`;
  }
  if (minutes < 60 * 3) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 8) {
    const m = minutes % 60;
    return m === 0 ? `${hours}h` : `${hours}h${m}m`;
  }
  if (hours < 48) return `${hours}h`;
  if (hours < 24 * 8) {
    const h = hours % 24;
    const d = Math.floor(hours / 24);
    return h === 0 ? `${d}d` : `${d}d${h}h`;
  }
  if (hours < 24 * 365 * 2) return `${Math.floor(hours / 24)}d`;
  if (hours < 24 * 365 * 8) {
    const dy = Math.floor((hours / 24) % 365);
    const y = Math.floor(hours / 24 / 365);
    return dy === 0 ? `${y}y` : `${y}y${dy}d`;
  }
  return `${Math.floor(hours / 24 / 365)}y`;
}

/** Go's time.Duration.String() for whole seconds: "10s", "1m20s", "5m0s", "1h0m0s". */
export function goDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 60) return `${s}s`;
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}h${m}m${sec}s` : `${m}m${sec}s`;
}

/** Docker's "2 seconds ago" style (go-units HumanDuration). */
export function dockerHumanDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  if (s < 1) return 'Less than a second';
  if (s === 1) return '1 second';
  if (s < 60) return `${s} seconds`;
  const m = Math.floor(s / 60);
  if (m === 1) return 'About a minute';
  if (m < 60) return `${m} minutes`;
  const h = Math.round(s / 3600);
  if (h === 1) return 'About an hour';
  if (h < 48) return `${h} hours`;
  if (h < 24 * 7 * 2) return `${Math.floor(h / 24)} days`;
  if (h < 24 * 30 * 2) return `${Math.floor(h / 24 / 7)} weeks`;
  if (h < 24 * 365 * 2) return `${Math.floor(h / 24 / 30)} months`;
  return `${Math.floor(h / 24 / 365)} years`;
}
