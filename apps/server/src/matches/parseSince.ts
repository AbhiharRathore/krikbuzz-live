/** `since` from an address: a whole number of 0 or more, or null if it is anything else. */
export function parseSince(value: unknown): number | null {
  const since = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(since) ? since : null;
}
