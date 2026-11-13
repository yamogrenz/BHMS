const reminderQuery = require('../payments/rent-reminder-query');
const { buildReminders, manilaToday } = require('../payments/rent-reminders');

// Called under the recipient's notification lock. Stable keys and the unique
// recipient/event index make polling and multiple devices safe to repeat.
async function syncBillingNotifications(client, user) {
  if (user.role !== 'tenant') return;
  const today = manilaToday();
  const leases = (await client.query(reminderQuery, [user.sub, today])).rows;
  const reminders = buildReminders(leases, today).filter((reminder) => reminder.can_pay);
  const charges = (
    await client.query(
      `SELECT c.id,c.electricity_cents,c.water_cents,
    to_char(ub.billing_month,'YYYY-MM') AS billing_month,r.room_number,bh.name AS property
    FROM room_utility_charges c JOIN room_utility_bills ub ON ub.id=c.bill_id
    JOIN rooms r ON r.id=ub.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
    WHERE c.tenant_id=$1 AND NOT EXISTS(SELECT 1 FROM payments p WHERE p.utility_charge_id=c.id
      AND p.payment_status IN ('pending','paid')) ORDER BY c.id`,
      [user.sub],
    )
  ).rows;
  const money = (value) =>
    new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(value);
  const events = reminders.map((reminder) => ({
    key: 'rent_due:' + reminder.reminder_key,
    kind: 'rent_due',
    id: reminder.booking_id,
    message: reminder.message,
    target: { type: 'rent_due', recordId: reminder.booking_id, rentMonth: reminder.rent_month },
  }));
  for (const charge of charges) {
    const room = /^room\b/i.test(charge.room_number)
      ? charge.room_number
      : 'Room ' + charge.room_number;
    events.push({
      key: 'utility_bill:' + charge.id,
      kind: 'utility_bill',
      id: charge.id,
      message: `New electricity & water bill · ${room} · ${charge.property} · ${charge.billing_month}: electricity ${money(Number(charge.electricity_cents) / 100)} + water ${money(Number(charge.water_cents) / 100)}.`,
      target: { type: 'utility_bill', recordId: Number(charge.id) },
    });
  }
  for (const event of events)
    await client.query(
      `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
    VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(recipient_id,event_key) DO NOTHING`,
      [user.sub, event.key, event.kind, event.id, event.message, JSON.stringify(event.target)],
    );
  // Keep notification history, while removing resolved/pending payments and
  // superseded reminder stages from unread badges.
  await client.query(
    `UPDATE account_notifications SET read_at=COALESCE(read_at,NOW())
    WHERE recipient_id=$1 AND kind IN ('rent_due','utility_bill') AND NOT(event_key=ANY($2::text[]))`,
    [user.sub, events.map((event) => event.key)],
  );
}
module.exports = { syncBillingNotifications };
