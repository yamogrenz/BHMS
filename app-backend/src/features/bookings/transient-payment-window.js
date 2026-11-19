const paymentWindows = Object.freeze([2, 4, 6, 12]);
function paymentWindow(value = 4) {
  const hours = Number(value);
  if (!['number', 'string'].includes(typeof value) || !paymentWindows.includes(hours))
    throw Object.assign(new Error('Choose a payment window of 2, 4, 6, or 12 hours.'), { status: 400 });
  return hours;
}
// Booking dates/times are Philippine local time; deadlines are timestamptz.
const deadlineSql = "LEAST(NOW()+reservation_hold_hours*INTERVAL '1 hour',(move_in_date+check_in_time) AT TIME ZONE 'Asia/Manila')";
module.exports = { paymentWindows, paymentWindow, deadlineSql };
