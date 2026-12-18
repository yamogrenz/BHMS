const { firstRentDueDate, validRentSchedule } = require('../leases/rent-schedule');
const { fail } = require('./reservation-rules');

// The review queries return calendar dates as YYYY-MM-DD, independent of the server timezone.
function approvalSchedule({ rentDueTiming = 'lease_start', rentDueDate = null }, bookings) {
  if (!['lease_start', 'after_first_month', 'custom'].includes(rentDueTiming)) {
    throw fail('Choose a rent due schedule.');
  }
  for (const booking of bookings) {
    const { move_in_date: start, move_out_date: end } = booking;
    if (!validRentSchedule(rentDueTiming, rentDueDate, start, end)) {
      throw fail('Choose a first rent date on or after move-in and before move-out for every selected booking.');
    }
    const first = firstRentDueDate({
      start_date: start, rent_due_timing: rentDueTiming, rent_due_date: rentDueDate,
    });
    if (!first || (end && first >= end)) {
      throw fail('The first rent payment must fall before move-out. Choose an earlier due date.');
    }
  }
  return { timing: rentDueTiming, date: rentDueDate };
}

async function createBookingLeases(client, ids, schedule) {
  await client.query(
    `INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,end_date,monthly_rate,rent_due_timing,rent_due_date)
     SELECT b.id,b.tenant_id,bh.owner_id,b.room_id,b.move_in_date,b.move_out_date,b.monthly_rate,$2,$3
     FROM bookings b JOIN rooms r ON r.id=b.room_id JOIN boarding_houses bh ON bh.id=r.boarding_house_id
     WHERE b.id=ANY($1::bigint[]) AND b.status='confirmed'`,
    [ids, schedule.timing, schedule.date],
  );
}

// Once the lease exists, show its current schedule, including subsequent edits.
const bookingScheduleFields = `to_char(b.move_in_date,'YYYY-MM-DD') AS move_in_date,
  to_char(b.move_out_date,'YYYY-MM-DD') AS move_out_date,
  COALESCE(l.rent_due_timing,b.lease_due_timing) AS rent_due_timing,
  to_char(CASE WHEN l.id IS NULL THEN b.lease_due_date ELSE l.rent_due_date END,'YYYY-MM-DD') AS rent_due_date`;

module.exports = { approvalSchedule, createBookingLeases, bookingScheduleFields };
