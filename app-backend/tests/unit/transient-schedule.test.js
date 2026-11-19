const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { schedule, timestamp } = require('../../src/features/bookings/transient-schedule');
test('tenant chooses arrival and days; departure is exactly 24 hours per day across year and leap boundaries', () => {
  for (const [start, time, days, end] of [
    ['2028-02-28', '16:30', 2, '2028-03-01'],
    ['2026-12-31', '23:45', 1, '2027-01-01'],
  ]) {
    const s = schedule(start, time, days, 0);
    assert.equal(s.end, end);
    assert.equal(s.departure - s.arrival, days * 86400000);
    assert.equal(s.time, time);
  }
});
test('schedule rejects less than a day, fractional days, invalid times and past arrivals', () => {
  for (const days of [0, -1, 0.5, 1.5, 366, null, true, ''])
    assert.throws(() => schedule('2099-12-01', '16:30', days, 0));
  for (const time of ['', '25:00', '14:60', '16:30junk'])
    assert.throws(() => schedule('2099-12-01', time, 1, 0));
  assert.throws(() => schedule('2099-02-30', '16:30', 1, 0));
  assert.throws(() => schedule('2026-11-15', '09:00', 1, Date.parse('2026-11-15T10:00:00+08:00')));
  assert.equal(timestamp('2026-11-15', '16:30:00'), Date.parse('2026-11-15T16:30:00+08:00'));
});
