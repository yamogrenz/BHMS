const { cents } = require('./payment-fields');
const reminderDays = 7;
function manilaToday(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA',{ timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit' }).formatToParts(now);
  const get = type => parts.find(part => part.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) === value;
}
function monthDate(year,month,anchorDay) {
  const last = new Date(Date.UTC(year,month+1,0)).getUTCDate();
  return `${year}-${String(month+1).padStart(2,'0')}-${String(Math.min(anchorDay,last)).padStart(2,'0')}`;
}
function buildReminders(leases,today = manilaToday()) {
  if (!validDate(today)) throw new Error('Invalid reminder date.');
  const dayMs = 86400000, reminders = [];
  const currentYear = Number(today.slice(0,4)), currentMonth = Number(today.slice(5,7))-1;
  for (const lease of leases) {
    const fee = cents(lease.monthly_rate);
    if (!validDate(lease.start_date) || (lease.end_date && !validDate(lease.end_date)) || !Number.isSafeInteger(fee) || fee <= 0) continue;
    for (const offset of [0,1]) {
      const absoluteMonth = currentYear*12+currentMonth+offset;
      const dueDate = monthDate(Math.floor(absoluteMonth/12),absoluteMonth%12,Number(lease.start_date.slice(8,10)));
      const days = Math.round((Date.parse(`${dueDate}T00:00:00Z`)-Date.parse(`${today}T00:00:00Z`))/dayMs);
      // end_date is the move-out date: do not bill a new full month beginning that day.
      if (days < 0 || days > reminderDays || dueDate < lease.start_date || (lease.end_date && dueDate >= lease.end_date)) continue;
      const month = dueDate.slice(0,7);
      const payments = (Array.isArray(lease.rent_payments) ? lease.rent_payments : []).filter(payment => payment.rent_month === month && payment.gateway_livemode !== false);
      const received = payments.filter(payment => payment.payment_status === 'paid').reduce((sum,payment) => sum+(Number.isFinite(cents(payment.amount)) ? cents(payment.amount) : 0),0);
      if (received >= fee) continue;
      const pending = payments.find(payment => payment.payment_status === 'pending');
      const status = pending ? 'pending' : received > 0 ? 'partial' : 'unpaid';
      const stage = days === 0 ? 'today' : days === 1 ? 'tomorrow' : days <= 3 ? 'soon' : 'week';
      const money = new Intl.NumberFormat('en-PH',{ style:'currency',currency:'PHP' }).format((fee-received)/100);
      const room = `${lease.boarding_house_name} · Room ${lease.room_number}`;
      const when = days === 0 ? 'due today' : days === 1 ? 'due tomorrow' : `due in ${days} days`;
      const message = pending ? `${room}: your ${month} payment is awaiting ${pending.payment_provider ? 'GCash confirmation' : 'owner verification'}. Do not submit another transfer.`
        : received > 0 ? `${room}: ${money} remains for ${month}. Contact the owner to confirm the balance before paying.`
        : `${room}: your ${money} monthly room fee is ${when} (${dueDate}). Review and approve your GCash payment.`;
      reminders.push({ id:`${lease.booking_id}:${month}`,reminder_key:`${lease.booking_id}:${dueDate}:${fee}:${stage}`,
        booking_id:Number(lease.booking_id),lease_id:Number(lease.lease_id),booking_reference:lease.booking_reference,
        boarding_house_name:lease.boarding_house_name,room_number:lease.room_number,rent_month:month,due_date:dueDate,
        days_until_due:days,amount:fee/100,remaining_amount:(fee-received)/100,status,can_pay:status === 'unpaid',
        payment_id:pending ? Number(pending.id) : null,payment_provider:pending?.payment_provider || null,
        has_unallocated_payments:!!lease.has_unallocated_payments,message });
    }
  }
  return reminders.sort((one,two) => one.due_date.localeCompare(two.due_date) || one.booking_id-two.booking_id);
}
module.exports = { manilaToday,buildReminders,reminderDays };
