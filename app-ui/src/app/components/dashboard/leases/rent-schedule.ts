export type RentDueTiming = 'lease_start' | 'after_first_month' | 'custom' | 'month_start' | 'month_end';
interface Schedule { start_date: string; end_date?: string | null; rent_due_timing?: RentDueTiming; rent_due_date?: string | null; due_day?: number; }
function validDay(value?: string | null): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
}
export function rentDueLabel(lease: Schedule): string {
  if (lease.rent_due_timing === 'month_start') return 'Start of month (1st)';
  if (lease.rent_due_timing === 'month_end') return 'End of month (last day)';
  const day = lease.rent_due_timing === 'custom' ? Number(lease.rent_due_date?.slice(8,10)) : Number(lease.start_date?.slice(8,10)) || lease.due_day;
  return day ? 'Day ' + day + ' monthly' : 'Not recorded';
}
export function scheduledDueDate(lease: Schedule, month: string): string {
  const last = new Date(Date.UTC(+month.slice(0,4),+month.slice(5,7),0)).getUTCDate();
  const anchor = lease.rent_due_timing === 'month_start' ? 1 : lease.rent_due_timing === 'month_end' ? last : Number((lease.rent_due_timing === 'custom' ? lease.rent_due_date : lease.start_date)?.slice(8,10));
  return month + '-' + String(Math.min(anchor,last)).padStart(2,'0');
}
export function firstRentDue(lease: Schedule): string {
  const start = lease.start_date;
  if (!validDay(start)) return '';
  if (lease.rent_due_timing === 'custom') return validDay(lease.rent_due_date) && lease.rent_due_date >= start ? lease.rent_due_date : '';
  const nextMonth = new Date(Date.UTC(+start.slice(0,4),+start.slice(5,7),1)).toISOString().slice(0,7);
  if (lease.rent_due_timing === 'after_first_month') return scheduledDueDate(lease,nextMonth);
  const due = scheduledDueDate(lease,start.slice(0,7));
  return due < start ? scheduledDueDate(lease,nextMonth) : due;
}
export function validRentSchedule(lease: Schedule): boolean {
  return ['lease_start','after_first_month','custom','month_start','month_end'].includes(lease.rent_due_timing || '') &&
    (lease.rent_due_timing !== 'custom' || !!firstRentDue(lease) && (!lease.end_date || firstRentDue(lease) < lease.end_date));
}
export function rentScheduleLabel(lease: Schedule): string {
  const first=firstRentDue(lease), date=first ? new Date(first+'T00:00:00Z').toLocaleDateString('en-PH',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'}) : 'not selected';
  if (lease.rent_due_timing === 'custom') return 'Custom first due: '+date+'; '+rentDueLabel(lease);
  if (lease.rent_due_timing === 'after_first_month') return 'One month after lease start; first due '+date;
  return rentDueLabel(lease);
}
