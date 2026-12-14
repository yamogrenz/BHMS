import { firstRentDue, scheduledDueDate } from '../../leases/rent-schedule';
import type { Booking } from '../../bookings/booking';
import type { LeaseRecord } from '../../leases/lease-records';
import type { RentReminder } from '../../payments/rent-reminder';
import type { VisitRequest } from '../../visits/visit-request';

export type TenantDestination =
  'bookings' | 'leases' | 'payments' | 'maintenance' | 'messages' | 'visits';
export interface TenantMilestone {
  id: string;
  leaseId?: number;
  bookingId?: number;
  paymentId?: number | null;
  rentMonth?: string;
  kind: 'rent' | 'visit' | 'move' | 'lease' | 'request' | 'repair';
  title: string;
  detail: string;
  date: string | null;
  target: TenantDestination;
  action: string;
  urgent: boolean;
}
export const manilaDay = (now: Date) =>
  new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10);
const day = (value?: string | null) => value?.slice(0, 10) || '';
const validDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
const daysBetween = (one: string, two: string) =>
  Math.round((Date.parse(two) - Date.parse(one)) / 86400000);
export function roomName(value?: string): string {
  return value
    ? /^room\b/i.test(value)
      ? value.replace(/^room\b/i, 'Room')
      : 'Room ' + value
    : 'Room';
}
export function relativeDay(date: string, today: string): string {
  const days = daysBetween(today, date);
  return days < 0
    ? `${Math.abs(days)} day${days === -1 ? '' : 's'} overdue`
    : days === 0
      ? 'today'
      : days === 1
        ? 'tomorrow'
        : `in ${days} days`;
}
export function currentStays(leases: readonly LeaseRecord[], today: string): LeaseRecord[] {
  return leases
    .filter(
      (lease) =>
        lease.status === 'active' &&
        validDay(day(lease.start_date)) &&
        day(lease.start_date) <= today &&
        (!lease.end_date || day(lease.end_date) > today),
    )
    .sort((a, b) => b.start_date.localeCompare(a.start_date));
}
export function separateRequests(
  bookings: readonly Booking[],
  leases: readonly LeaseRecord[],
): Booking[] {
  // Match by booking ID, never by room: another request for the same room is a separate application.
  const linked = new Set(
    leases.filter((lease) => lease.booking_id != null).map((lease) => String(lease.booking_id)),
  );
  return bookings
    .filter((booking) => !linked.has(String(booking.id)))
    .sort(
      (a, b) =>
        (b.created_at || b.move_in_date || '').localeCompare(
          a.created_at || a.move_in_date || '',
        ) || b.id - a.id,
    );
}

function nextMonth(month: string): string {
  return new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 1)).toISOString().slice(0, 7);
}
export function rentMilestones(
  leases: readonly LeaseRecord[],
  reminders: readonly RentReminder[],
  today: string,
): TenantMilestone[] {
  const rows = new Map<string, TenantMilestone>();
  for (const lease of leases) {
    const start = day(lease.start_date),
      end = day(lease.end_date);
    if (
      lease.status !== 'active' ||
      !validDay(start) ||
      !(Number(lease.monthly_rate) > 0) ||
      (end && end <= today)
    )
      continue;
    const firstDue = firstRentDue(lease);
    if (!firstDue) continue;
    const current = day(lease.current_due_date),
      status = lease.current_payment_status;
    const knownCurrent = lease.billing_month === today.slice(0, 7);
    let due = scheduledDueDate(lease, today.slice(0, 7));
    let review = false,
      balance = false;
    if (
      knownCurrent &&
      current >= firstDue &&
      validDay(current) &&
      status &&
      !['paid', 'not_due'].includes(status)
    ) {
      due = current;
      review = status === 'pending';
      balance = true;
    } else {
      if (due < today || (knownCurrent && status === 'paid'))
        due = scheduledDueDate(lease, nextMonth(today.slice(0, 7)));
      while (due < firstDue || due < today)
        due = scheduledDueDate(lease, nextMonth(due.slice(0, 7)));
    }
    if (end && due >= end) continue; // Move-out dates do not begin a new rent month.
    const title = review
      ? 'Rent receipt awaiting review'
      : due < today
        ? `Rent ${relativeDay(due, today)}`
        : `Next rent due ${relativeDay(due, today)}`;
    rows.set(String(lease.id), {
      id: `rent:${lease.id}`,
      leaseId: lease.id,
      bookingId: lease.booking_id,
      rentMonth: due.slice(0, 7),
      kind: 'rent',
      title,
      date: due,
      target: 'payments',
      action: review ? 'View receipt' : balance ? 'Review rent' : 'Payments',
      urgent: !review && due <= today,
      detail: `${roomName(lease.room_number)} · ${lease.boarding_house_name} · ${review ? 'Awaiting owner verification' : balance ? 'Check your remaining balance' : 'Monthly lease schedule'}`,
    });
  }
  // The reminder API supplies verified payment state near the due date.
  for (const reminder of reminders) {
    const due = day(reminder.due_date);
    if (!validDay(due)) continue;
    const existing = rows.get(String(reminder.lease_id));
    if (existing?.urgent && existing.date && existing.date < due) continue;
    const review = reminder.status === 'pending';
    rows.set(String(reminder.lease_id), {
      id: `rent:${reminder.lease_id}`,
      leaseId: reminder.lease_id,
      bookingId: reminder.booking_id,
      paymentId: reminder.payment_id,
      rentMonth: reminder.rent_month,
      kind: 'rent',
      date: due,
      target: 'payments',
      action: review ? 'View receipt' : reminder.can_pay ? 'Pay rent' : 'Review balance',
      urgent: !review && due <= today,
      title: review
        ? 'Rent receipt awaiting review'
        : due < today
          ? `Rent ${relativeDay(due, today)}`
          : `Next rent due ${relativeDay(due, today)}`,
      detail: `${roomName(reminder.room_number)} · ${reminder.boarding_house_name} · ${review ? 'Awaiting owner verification' : reminder.status === 'partial' ? 'Partially paid' : 'Review payment details'}`,
    });
  }
  return [...rows.values()].sort(
    (a, b) => Number(b.urgent) - Number(a.urgent) || (a.date || '').localeCompare(b.date || ''),
  );
}
export function upcomingVisitRequests(visits: readonly VisitRequest[], now: Date): VisitRequest[] {
  const today = manilaDay(now);
  return visits.filter((visit) => {
    const date = day(visit.confirmed_visit_date ?? visit.preferred_visit_date);
    if (!['pending', 'approved'].includes(visit.status) || !validDay(date) || date < today)
      return false;
    const time = (visit.confirmed_visit_time ?? visit.preferred_visit_time)?.slice(0, 5);
    return (
      !time ||
      !/^\d{2}:\d{2}$/.test(time) ||
      Date.parse(date + 'T' + time + ':00+08:00') >= now.getTime()
    );
  });
}
export function tenantMilestones(
  leases: readonly LeaseRecord[],
  reminders: readonly RentReminder[],
  visits: readonly VisitRequest[],
  bookings: readonly Booking[],
  now: Date,
): TenantMilestone[] {
  const today = manilaDay(now),
    rows = rentMilestones(leases, reminders, today);
  for (const visit of upcomingVisitRequests(visits, now)) {
    const date = day(visit.confirmed_visit_date ?? visit.preferred_visit_date);
    const approved = visit.status === 'approved';
    rows.push({
      id: `visit:${visit.id}`,
      kind: 'visit',
      date,
      target: 'visits',
      action: 'Visit requests',
      urgent: false,
      title: `${approved ? 'Upcoming visit' : 'Requested visit'} ${relativeDay(date, today)}`,
      detail: `${roomName(visit.room_number)} · ${visit.boarding_house_name} · ${approved ? 'Approved · Confirm viewing time with owner' : 'Awaiting owner approval'}`,
    });
  }
  for (const lease of leases) {
    const start = day(lease.start_date),
      end = day(lease.end_date);
    if (lease.status !== 'active') continue;
    if (validDay(start) && start > today)
      rows.push({
        id: `move:${lease.id}`,
        kind: 'move',
        date: start,
        target: 'leases',
        action: 'My leases',
        urgent: false,
        title: `Move-in ${relativeDay(start, today)}`,
        detail: `${roomName(lease.room_number)} · ${lease.boarding_house_name} · Accepted lease`,
      });
    if (validDay(end) && end >= today && daysBetween(today, end) <= 30)
      rows.push({
        id: `end:${lease.id}`,
        kind: 'lease',
        date: end,
        target: 'leases',
        action: 'Review lease',
        urgent: false,
        title: `Lease ends ${relativeDay(end, today)}`,
        detail: `${roomName(lease.room_number)} · Discuss your next steps with the owner`,
      });
  }
  rows.sort(
    (a, b) =>
      Number(b.urgent) - Number(a.urgent) ||
      (a.date || '').localeCompare(b.date || '') ||
      a.id.localeCompare(b.id),
  );
  if (!rows.length) {
    const pending = separateRequests(bookings, leases).filter(
      (booking) => booking.status === 'pending',
    );
    if (pending.length)
      rows.push({
        id: 'requests',
        kind: 'request',
        date: null,
        target: 'bookings',
        action: 'My bookings',
        urgent: false,
        title: `${pending.length} booking request${pending.length === 1 ? '' : 's'} awaiting review`,
        detail:
          'Your owner will review your application. A pending request does not reserve a room.',
      });
  }
  return rows.slice(0, 3);
}
