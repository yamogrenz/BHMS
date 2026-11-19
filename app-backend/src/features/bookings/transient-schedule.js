const { validDate } = require('../leases/lease-billing');
const fail = (message) => Object.assign(new Error(message), { status: 400 });
const validTime = (value) => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
function schedule(start, time, days, now = Date.now()) {
  if (
    !validDate(start) ||
    !validTime(time) ||
    !['number', 'string'].includes(typeof days) ||
    !Number.isInteger(Number(days)) ||
    Number(days) < 1 ||
    Number(days) > 365
  )
    throw fail('Choose a valid arrival date and time, and a stay of 1 to 365 whole days.');
  const count = Number(days),
    arrival = Date.parse(start + 'T' + time + ':00+08:00');
  if (!Number.isFinite(arrival) || arrival <= now)
    throw fail('Choose an arrival date and time in the future (Philippine time).');
  const end = new Date(Date.parse(start + 'T00:00:00Z') + count * 86400000)
    .toISOString()
    .slice(0, 10);
  if (!validDate(end)) throw fail('Choose a valid departure date.');
  return { start, end, time, days: count, arrival, departure: arrival + count * 86400000 };
}
function timestamp(date, time) {
  const value =
    typeof date === 'string'
      ? date.slice(0, 10)
      : new Date(date).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });
  return Date.parse(value + 'T' + String(time || '00:00').slice(0, 5) + ':00+08:00');
}
module.exports = { schedule, timestamp, validTime };
