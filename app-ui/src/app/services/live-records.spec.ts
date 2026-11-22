import { reconcileRecords, sameJsonValue } from './live-records';

describe('Background response reconciliation', () => {
  const first = { id: 1, title: 'Room 101', photos: ['one.webp', 'two.webp'], details: { capacity: 3 } };
  const second = { id: 2, title: 'Room 102', photos: [], details: { capacity: 2 } };
  it('keeps the array and nested photo inputs unchanged for an identical JSON response', () => {
    const rows = [first, second];
    const response = JSON.parse(JSON.stringify(rows));
    expect(reconcileRecords(rows, response, row => row.id)).toBe(rows);
  });
  it('updates changed rows without replacing their unaffected neighbors', () => {
    const response = [{ ...first, title: 'Updated room' }, JSON.parse(JSON.stringify(second))];
    const result = reconcileRecords([first, second], response, row => row.id);
    expect(result[0].title).toBe('Updated room');
    expect(result[1]).toBe(second);
    expect(first.title).toBe('Room 101');
  });
  it('applies additions, deletions, ordering and a genuinely empty response', () => {
    const added = { ...first, id: 3 };
    const result = reconcileRecords([first, second], [{ ...second }, added], row => row.id);
    expect(result.map(row => row.id)).toEqual([2, 3]);
    expect(result[0]).toBe(second);
    expect(reconcileRecords(result, [], row => row.id)).toEqual([]);
    expect(reconcileRecords([first, second], [{ ...second }, { ...first }], row => row.id)[1]).toBe(first);
  });
  it('ignores property order but detects changed and removed nested values', () => {
    const rows = [first];
    expect(reconcileRecords(rows, [{ details: { capacity: 3 }, photos: [...first.photos], title: first.title, id: 1 }], row => row.id)).toBe(rows);
    expect(reconcileRecords(rows, [{ ...first, photos: ['changed.webp'] }], row => row.id)).not.toBe(rows);
    expect(sameJsonValue(first, { ...first, details: {} })).toBe(false);
  });
});
