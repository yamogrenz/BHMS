const { randomUUID } = require('node:crypto');
const { cents } = require('../payments/payment-fields');

// Called inside the lease edit transaction so the update and its notification
// are either both saved or both rolled back, including for offline tenants.
async function notifyLeaseEdit(client, before, after) {
  const fields = [
    ['monthly rent', cents(before.monthly_rate), cents(after.monthly_rate)],
    ['required deposit', cents(before.deposit_amount), cents(after.deposit_amount)],
    ['deposit rule', before.deposit_months == null ? null : Number(before.deposit_months), after.deposit_months == null ? null : Number(after.deposit_months)],
    ['occupant count', Number(before.number_of_occupants), Number(after.number_of_occupants)],
    ['end date', before.end_day ?? null, after.end_date ?? null],
    ['rent due schedule', before.rent_due_timing || 'lease_start', after.rent_due_timing || 'lease_start'],
    ['first due date', before.rent_due_day ?? null, after.rent_due_date ?? null],
    ['lease notes', (before.notes || '').trim(), (after.notes || '').trim()],
  ];
  const changed = fields.filter(([, oldValue, newValue]) => oldValue !== newValue).map(([label]) => label);
  if (!changed.length) return;
  const room = /^room\b/i.test(after.room_number) ? after.room_number : `Room ${after.room_number}`;
  const message = `Your owner updated your lease · ${room} · ${after.boarding_house_name}. Changed: ${changed.join(', ')}. Open your lease to review the updated details.`;
  // Each successful edit is an event: returning to older terms must notify too.
  await client.query(
    `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
      VALUES($1,$2,'lease',$3,$4,$5::jsonb)`,
    [before.tenant_id, `lease-updated:${before.id}:${randomUUID()}`, before.id, message,
      JSON.stringify({ type: 'lease', recordId: Number(before.id) })],
  );
}

// Write before commit so even a tenant who has never opened the dashboard gets the alert.
async function notifyLeaseEnd(client, lease, actor) {
  const room = /^room\b/i.test(lease.room_number) ? lease.room_number : `Room ${lease.room_number}`;
  const date = new Intl.DateTimeFormat('en-PH', {
    month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila',
  }).format(new Date(lease.end_date + 'T00:00:00Z'));
  const reference = lease.public_reference || lease.booking_reference;
  const message = `${actor} ended your lease for ${room} at ${lease.boarding_house_name} effective ${date}. ${reference}`;
  await client.query(
    `INSERT INTO account_notifications(recipient_id,event_key,kind,record_id,message,target)
      VALUES($1,$2,'lease',$3,$4,$5::jsonb)`,
    [lease.tenant_id, `lease-ended:${lease.id}:${randomUUID()}`, lease.id, message,
      JSON.stringify({ type: 'lease', recordId: Number(lease.id) })],
  );
}

module.exports = { notifyLeaseEdit, notifyLeaseEnd };
