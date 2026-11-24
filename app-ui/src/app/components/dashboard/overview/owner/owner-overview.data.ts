import { roomCapacityState, RoomCapacity } from '../../../../services/room-capacity';

type Id = number | string;
export interface ReportProperty { id: Id; name: string; }
export interface ReportRoom extends RoomCapacity { room_type?:string; id: Id; boarding_house_id?: Id; status: string; }
export interface ReportPayment {
  id: Id; booking_id?: Id; boarding_house_id?: Id; amount: number | string;
  stay_type?:string; payment_for: string; payment_status: string; gateway_livemode?: boolean | null;
  paid_at?: string | null; created_at: string; boarding_house_name?: string;
}
export interface ReportLease {
  id: Id; booking_id?: Id; room_id?: Id; room_number: string; boarding_house_name: string;
  monthly_rate: number | string; status: string; booking_status?: string;
  start_date: string; end_date?: string | null; billing_month?: string;
  current_due_date?: string | null; current_payment_status?: string; current_remaining_amount?: number | string;
}
export interface ReportRequest { id: Id; status: string; }
export type ReportSources = Record<string, 'loading' | 'ready' | 'error'>;
export const REPORT_SOURCES = ['properties', 'rooms', 'payments', 'leases', 'bookings', 'visits'];

export function manilaDate(value = new Date()): string {
  return new Date(value.getTime() + 8 * 3600000).toISOString().slice(0, 10);
}
export function shiftMonth(month: string, offset: number): string {
  return new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7) - 1 + offset, 1)).toISOString().slice(0, 7);
}
export function monthLabel(month: string): string {
  return new Date(month + '-01T00:00:00Z').toLocaleDateString('en-PH', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}
const money = (value: unknown): number => {
  if (typeof value !== 'number' && typeof value !== 'string' || String(value).trim() === '') return 0;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number < 1e12 ? Math.round(number * 100) : 0;
};
const unique = <T extends { id: Id }>(rows: readonly T[]): T[] => [...new Map(rows.map(row => [String(row.id), row])).values()];
const dateOnly = (value?: string | null): string => value?.slice(0, 10) || '';
function paymentMonth(payment: ReportPayment): string {
  const value = payment.paid_at || payment.created_at;
  const time = Date.parse(value);
  return Number.isFinite(time) ? manilaDate(new Date(time)).slice(0, 7) : '';
}
export function buildOwnerReport(
  properties: readonly ReportProperty[], rooms: readonly ReportRoom[], payments: readonly ReportPayment[],
  leases: readonly ReportLease[], bookings: readonly ReportRequest[], visits: readonly ReportRequest[],
  month: string, now = new Date(),
) {
  const today = manilaDate(now), currentMonth = today.slice(0, 7);
  const allRooms = unique(rooms), allLeases = unique(leases), allPayments = unique(payments);
  const livePayments = allPayments.filter(p => p.gateway_livemode !== false);
  const paidRecords = livePayments.filter(p => p.payment_status === 'paid');
  const paid = paidRecords.filter(p => {
    const date = Date.parse(p.paid_at || p.created_at), amount = Number(p.amount);
    return (typeof p.amount === 'number' || typeof p.amount === 'string') && String(p.amount).trim() !== '' && Number.isFinite(amount) && amount >= 0 && amount < 1e12 && Number.isFinite(date) && date <= now.getTime();
  });
  const selected = paid.filter(p => paymentMonth(p) === month);
  const sum = (rows: ReportPayment[], type?: string) => rows.reduce((total, row) => total + (!type || row.payment_for === type ? money(row.amount) : 0), 0) / 100;
  const isRent=(p:ReportPayment)=>p.payment_for==='rent'||p.payment_for==='transient_balance'||p.payment_for==='reservation'&&p.stay_type==='transient';
  const isAdvance = (p: ReportPayment) => p.payment_for === 'reservation' && p.stay_type !== 'transient';
  const totals = (rows: ReportPayment[]) => {
    const rent = sum(rows.filter(isRent)), utilities = sum(rows, 'utility');
    const advances = sum(rows.filter(isAdvance)), deposits = sum(rows, 'deposit');
    const other = sum(rows.filter(p => !isRent(p) && !isAdvance(p) && !['utility', 'deposit'].includes(p.payment_for)));
    const collections = sum(rows.filter(p => p.payment_for !== 'deposit'));
    return { rent, utilities, other, advances, deposits, collections, receipts: sum(rows) };
  };
  const selectedTotals = totals(selected);
  const previousCollections = totals(paid.filter(p => paymentMonth(p) === shiftMonth(month, -1))).collections;
  const change = previousCollections > 0 ? Math.round((selectedTotals.collections - previousCollections) / previousCollections * 100) : null;
  const active = allLeases.filter(l => l.status === 'active' && dateOnly(l.start_date) <= today && (!l.end_date || dateOnly(l.end_date) > today) && (!l.booking_status || ['confirmed', 'checked_in'].includes(l.booking_status)));
  const billed = allLeases.filter(l => l.status === 'active' && l.billing_month === currentMonth && !!l.current_due_date && l.current_payment_status !== 'not_due');
  const knownBalances = billed.filter(l => l.current_remaining_amount != null && Number.isFinite(Number(l.current_remaining_amount)) && Number(l.current_remaining_amount) >= 0);
  const outstanding = knownBalances.reduce((total, l) => total + money(l.current_remaining_amount), 0) / 100;
  const overdue = knownBalances.filter(l => l.current_payment_status === 'overdue').reduce((total, l) => total + money(l.current_remaining_amount), 0) / 100;
  const capacity = allRooms.filter(r=>r.room_type!=='transient').map(roomCapacityState);
  const capacityComplete = capacity.every(c => c.total !== null && c.available !== null);
  const total = capacity.reduce((sum, c) => sum + (c.total || 0), 0);
  const available = capacity.reduce((sum, c) => sum + (c.available || 0), 0);
  const filled = total - available;
  const occupancy = capacityComplete && total ? Math.round(filled / total * 100) : null;
  const trend = Array.from({ length: 6 }, (_, i) => {
    const key = shiftMonth(month, i - 5), rows = paid.filter(p => paymentMonth(p) === key);
    return { month: key, label: monthLabel(key), ...totals(rows) };
  });
  const chartMax = Math.max(1, ...trend.map(p => p.collections));
  const roomById = new Map(allRooms.map(r => [String(r.id), r]));
  const bookingProperty = new Map(allLeases.filter(l => l.booking_id != null && l.room_id != null).map(l => [String(l.booking_id), roomById.get(String(l.room_id))?.boarding_house_id]));
  const houses = unique(properties);
  const propertyId = (p: ReportPayment): string | null => {
    const id = p.boarding_house_id ?? bookingProperty.get(String(p.booking_id));
    if (id != null) return String(id);
    const matches = houses.filter(h => h.name === p.boarding_house_name);
    return matches.length === 1 ? String(matches[0].id) : null;
  };
  const byProperty = houses.map(property => {
    const id = String(property.id), propertyRooms = allRooms.filter(r => String(r.boarding_house_id) === id);
    const slots = propertyRooms.filter(r=>r.room_type!=='transient').map(roomCapacityState);
    const complete = slots.every(s => s.total !== null && s.available !== null);
    const receipts = selected.filter(p => propertyId(p) === id);
    return { id, name: property.name, rooms: propertyRooms.length,
      available: complete ? slots.reduce((sum, s) => sum + (s.available || 0), 0) : null,
      total: complete ? slots.reduce((sum, s) => sum + (s.total || 0), 0) : null,
      ...totals(receipts) };
  });
  return { today, currentMonth, ...selectedTotals, paidCount: selected.length, change,
    outstanding, overdue, incompleteBalances: billed.length !== knownBalances.length || active.some(l => l.billing_month !== currentMonth || !l.current_payment_status), activeLeases: active.length,
    excludedPaid: paidRecords.length - paid.length,
    runRate: active.reduce((total, l) => total + money(l.monthly_rate), 0) / 100,
    total, available, filled, occupancy, capacityComplete, rooms: allRooms.length,
    maintenance: allRooms.filter(r => r.status === 'maintenance').length,
    pendingBookings: unique(bookings).filter(b => b.status === 'pending').length,
    pendingVisits: unique(visits).filter(v => v.status === 'pending').length,
    pendingPayments: livePayments.filter(p => p.payment_status === 'pending').length,
    invitations: allLeases.filter(l => l.status === 'pending_verification').length,
    testPayments: allPayments.filter(p => p.gateway_livemode === false && paymentMonth(p) === month).length,
    unmatched: selected.filter(p => !houses.some(h => String(h.id) === propertyId(p))).length,
    trend, chartMax, byProperty,
  };
}

export function ownerReportCsv(report: ReturnType<typeof buildOwnerReport>, month: string): string {
  const cell = (value: string | number) => '"' + String(value).replace(/^[\s=+@-]/, "'$&").replace(/"/g, '""') + '"';
  const rows = [
    ['KALIrent collection report', month], ['Scope', 'Verified paid records; test payments excluded. Not a profit or tax statement.'],
    ['Property', 'Rooms', 'Available slots', 'Total slots', 'Rent & stays (PHP)', 'Utilities collected (PHP)', 'Other collections (PHP)', 'Reservation advances (PHP)', 'Security deposits received (PHP)', 'Total collections (PHP)'],
    ...report.byProperty.map(p => [p.name, p.rooms, p.available ?? 'Unknown', p.total ?? 'Unknown', p.rent.toFixed(2), p.utilities.toFixed(2), p.other.toFixed(2), p.advances.toFixed(2), p.deposits.toFixed(2), p.receipts.toFixed(2)]),
    ['Portfolio totals', report.rooms, report.capacityComplete ? report.available : 'Unknown', report.capacityComplete ? report.total : 'Unknown', report.rent.toFixed(2), report.utilities.toFixed(2), report.other.toFixed(2), report.advances.toFixed(2), report.deposits.toFixed(2), report.receipts.toFixed(2)],
    ['Collections excluding security deposits (PHP)', report.collections.toFixed(2)],
    ['Unassigned paid records', report.unmatched],
    ['Excluded invalid or future-dated paid records', report.excludedPaid],
    ['Current rent balances as of', report.today], ['Outstanding rent (PHP)', report.incompleteBalances ? 'Unavailable: incomplete lease balances' : report.outstanding.toFixed(2)], ['Overdue rent (PHP)', report.incompleteBalances ? 'Unavailable: incomplete lease balances' : report.overdue.toFixed(2)],
    ['Note', 'Current balances and capacity are live snapshots, not historical month-end figures. Utility reimbursements and reservation advances are collections, not a statement of earnings. Security deposits are not income; provider payments, expenses and net profit are not tracked.'],
  ];
  return '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n');
}
