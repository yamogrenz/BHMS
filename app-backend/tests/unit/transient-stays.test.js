const { test } = require('node:test'),
  assert = require('node:assert/strict');
const { nights, roomSettings, day } = require('../../src/features/bookings/transient-stays');
test('short stays count nights across month and leap-year boundaries', () => {
  assert.equal(nights('2028-02-28', '2028-03-01'), 2);
  assert.equal(nights('2026-12-31', '2027-01-02'), 2);
  for (const pair of [
    ['2026-02-30', '2026-03-02'],
    ['2026-11-15', '2026-11-15'],
    ['2026-11-15', '2026-11-14'],
    ['2026-01-01', '2027-01-02'],
  ])
    assert.throws(() => nights(...pair));
});
test('transient settings require an explicit nightly price and valid guest and policy fields', () => {
  assert.throws(() => roomSettings({ monthlyRate: 1500 }));
  assert.equal(roomSettings({ nightlyRate: '1000.25' }).rate, 100025);
  for (const input of [
    { nightlyRate: 0 },
    { nightlyRate: -1 },
    { nightlyRate: 1, capacity: 1.5 },
    { nightlyRate: 1, capacity: 101 },
    { nightlyRate: 1, reservationRefundPolicy: 'custom' },
  ])
    assert.throws(() => roomSettings(input));
  assert.equal(
    roomSettings({}, { nightly_rate_cents: 100000, check_in_time: '14:00:00' }).checkIn,
    '14:00',
  );
});
test('PostgreSQL date objects preserve Philippine calendar day', () => {
  assert.equal(day(new Date('2026-11-14T16:00:00Z')), '2026-11-15');
  assert.equal(day('2026-11-15'), '2026-11-15');
});
