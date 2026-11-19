const { test } = require('node:test');
const assert = require('node:assert/strict');
const { paymentWindow } = require('../../src/features/bookings/transient-payment-window');
const { roomSettings } = require('../../src/features/bookings/transient-stays');
test('transient rooms default to four hours and support only the published choices', () => {
  assert.equal(paymentWindow(), 4);
  for (const hours of [2, 4, 6, 12]) assert.equal(paymentWindow(String(hours)), hours);
  for (const bad of [null, true, '', 0, -1, 3, 24, 1.5, Infinity, {}, []])
    assert.throws(() => paymentWindow(bad), { status: 400 });
});
test('room edits preserve explicit transient windows and monthly conversions get the new default', () => {
  const existing = { room_type: 'transient', nightly_rate_cents: 100000, reservation_hold_hours: 2 };
  assert.equal(roomSettings({}, existing).hours, 2);
  assert.equal(roomSettings({ reservationHoldHours: 12 }, existing).hours, 12);
  assert.equal(roomSettings({ nightlyRate: 500 }, { room_type: 'single', reservation_hold_hours: 24 }).hours, 4);
});
