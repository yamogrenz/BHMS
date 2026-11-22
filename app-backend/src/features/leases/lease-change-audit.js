const { cents } = require('../payments/payment-fields');
async function recordLeaseChange(client, before, after, actorId, action = 'lease_updated') {
  const fields = [
    ['Monthly rent (PHP)',cents(before.monthly_rate)/100,cents(after.monthly_rate)/100],
    ['Required deposit (PHP)',cents(before.deposit_amount)/100,cents(after.deposit_amount)/100],
    ['Occupants',Number(before.number_of_occupants),Number(after.number_of_occupants)],
    ['End date',before.end_day ?? null,after.end_date ?? null],
    ['Rent due schedule',before.rent_due_timing || 'lease_start',after.rent_due_timing || 'lease_start'],
    ['First due date',before.rent_due_day ?? null,after.rent_due_date ?? null],
    ['Status',before.status,after.status],
  ];
  const selected = action === 'lease_ended' ? fields.filter(([key]) => ['End date','Status'].includes(key)) : fields;
  const changes = Object.fromEntries(selected.filter(([,from,to]) => from !== to).map(([key,from,to]) => [key,{from,to}]));
  if (action === 'lease_updated' && (before.notes || '').trim() !== (after.notes || '').trim()) changes['Lease notes'] = {changed:true};
  if (!Object.keys(changes).length) return;
  await client.query(`INSERT INTO lease_change_events(lease_reference,actor_id,action,changes) VALUES($1,$2,$3,$4::jsonb)`,
    [before.public_reference,actorId,action,JSON.stringify(changes)]);
}
module.exports = { recordLeaseChange };
