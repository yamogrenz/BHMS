/** Compare JSON response values without depending on object property order. */
export function sameJsonValue(previous: unknown, incoming: unknown): boolean {
  if (Object.is(previous, incoming)) return true;
  if (!previous || !incoming || typeof previous !== 'object' || typeof incoming !== 'object') return false;
  if (Array.isArray(previous) !== Array.isArray(incoming)) return false;
  const before = previous as Record<string, unknown>, after = incoming as Record<string, unknown>;
  const keys = Object.keys(before);
  return keys.length === Object.keys(after).length && keys.every(key =>
    Object.prototype.hasOwnProperty.call(after, key) && sameJsonValue(before[key], after[key]));
}

/** Keep unchanged rows (and their photo/form inputs) stable during background polling.
 * The response still determines additions, removals, values and display order.
 */
export function reconcileRecords<T>(previous: T[], incoming: T[], key: (row: T) => string | number): T[] {
  const byId = new Map(previous.map(row => [key(row), row]));
  const rows = incoming.map(row => {
    const cached = byId.get(key(row));
    return cached !== undefined && sameJsonValue(cached, row) ? cached : row;
  });
  return rows.length === previous.length && rows.every((row, index) => row === previous[index]) ? previous : rows;
}
