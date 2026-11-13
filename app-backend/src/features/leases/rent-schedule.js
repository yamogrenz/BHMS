const rentDueTimings = ['lease_start', 'after_first_month', 'custom', 'month_start', 'month_end'];

function validDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

// A single calendar rule is shared by billing and reminders. Dates are date-only.
function monthlyDueDate(lease, month) {
  const lastDay = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const anchor = lease.rent_due_timing === 'month_start' ? 1
    : lease.rent_due_timing === 'month_end' ? lastDay
    : Number((lease.rent_due_timing === 'custom' ? lease.rent_due_date : lease.start_date)?.slice(8, 10));
  return `${month}-${String(Math.min(anchor, lastDay)).padStart(2, '0')}`;
}

function firstRentDueDate(lease) {
  if (!validDate(lease.start_date)) return null;
  if (lease.rent_due_timing === 'custom')
    return validDate(lease.rent_due_date) && lease.rent_due_date >= lease.start_date ? lease.rent_due_date : null;
  if (lease.rent_due_timing === 'after_first_month') {
    const month = new Date(Date.UTC(Number(lease.start_date.slice(0,4)), Number(lease.start_date.slice(5,7)), 1)).toISOString().slice(0,7);
    return monthlyDueDate(lease, month);
  }
  let due = monthlyDueDate(lease, lease.start_date.slice(0,7));
  if (due < lease.start_date) {
    const month = new Date(Date.UTC(Number(lease.start_date.slice(0,4)), Number(lease.start_date.slice(5,7)), 1)).toISOString().slice(0,7);
    due = monthlyDueDate(lease, month);
  }
  return due;
}

function validRentSchedule(timing, dueDate, startDate, endDate) {
  if (!rentDueTimings.includes(timing)) return false;
  if (timing !== 'custom') return dueDate == null;
  return validDate(dueDate) && dueDate >= startDate && (!endDate || dueDate < endDate);
}

module.exports = { rentDueTimings, monthlyDueDate, firstRentDueDate, validRentSchedule, validDate };
