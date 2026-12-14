import type { VisitRequest } from './visit-request';

// Visit schedules are entered in Kalibo's local time, irrespective of the device timezone.
export function ownerCanDeleteVisit(visit: VisitRequest, now = Date.now()): boolean {
  if (visit.status === 'declined' || visit.status === 'cancelled') return true;
  if (visit.status !== 'approved') return false;
  if (visit.proposed_visit_date && visit.proposed_visit_time &&
      Date.parse(visit.proposed_visit_date + 'T' + visit.proposed_visit_time + '+08:00') > now) return false;
  const date = visit.confirmed_visit_date ?? visit.preferred_visit_date;
  const time = visit.confirmed_visit_time ?? visit.preferred_visit_time;
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !time || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,6})?)?$/.test(time)) return false;
  const calendar = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== date) return false;
  const scheduled = Date.parse(date + 'T' + time + '+08:00');
  return Number.isFinite(scheduled) && now >= scheduled + 24 * 60 * 60 * 1000;
}
