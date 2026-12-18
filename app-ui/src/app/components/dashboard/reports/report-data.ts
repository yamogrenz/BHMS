import { monthLabel, shiftMonth } from '../overview/owner/owner-overview.data';

export type Mode = 'Occupancy' | 'Reservations' | 'Financial';
type Id = string | number;
type Outcome = 'pending' | 'payment' | 'accepted' | 'declined' | 'cancelled' | 'expired';
type Category = 'rent' | 'utilities' | 'advances' | 'other' | 'deposits';
interface Room {
  id: Id;
  property: Id;
  room: string;
  type: string;
  status: string;
  capacity: number;
  occupied: number;
  reserved: number;
  history: Record<string, number>;
  outstanding: number;
  overdue: number;
}
export interface ReportData {
  properties: { id: Id; name: string }[];
  rooms: Room[];
  bookings: { room: Id; month: string; outcome: Outcome; count: number }[];
  payments: { room: Id; month: string; category: Category; cents: string | number }[];
  today: string;
  generated: string;
  from: string;
  to: string;
}
export type Value = string | number | null;
export interface Table {
  name: string;
  note: string;
  headers: string[];
  rows: Value[][];
  money?: number[];
}
const blank = () => ({
  rooms: 0,
  capacity: 0,
  occupied: 0,
  reserved: 0,
  available: 0,
  blocked: 0,
  maintenance: 0,
  requests: 0,
  pending: 0,
  payment: 0,
  accepted: 0,
  declined: 0,
  cancelled: 0,
  expired: 0,
  rent: 0,
  utilities: 0,
  advances: 0,
  other: 0,
  deposits: 0,
  outstanding: 0,
  overdue: 0,
});
type Totals = ReturnType<typeof blank>;
const collections = (v: Totals) => v.rent + v.utilities + v.advances + v.other;
const rate = (n: number, d: number) => (d ? Math.round((1000 * n) / d) / 10 : null);
const php = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
export const pesos = (n: number) => php.format(n / 100);
const percent = (p: number | null) => (p === null ? '—' : p + '%');

export function buildReport(data: ReportData, mode: Mode, propertyId: string) {
  const total = blank();
  const months = new Map<string, Totals>();
  for (let m = data.from; m <= data.to; m = shiftMonth(m, 1)) months.set(m, blank());
  const properties = new Map(
    data.properties
      .filter((p) => !propertyId || String(p.id) === propertyId)
      .map((p) => [String(p.id), { name: p.name, totals: blank() }]),
  );
  const rooms = new Map<string, { label: string; property: string; totals: Totals }>();
  const groups = new Map<string, Totals[]>();
  for (const room of data.rooms) {
    const prop = properties.get(String(room.property));
    if (!prop || (mode === 'Occupancy' && room.type === 'transient')) continue;
    const stats = blank(),
      targets = [total, prop.totals, stats];
    rooms.set(String(room.id), { label: room.room, property: prop.name, totals: stats });
    groups.set(String(room.id), targets);
    const free = Math.max(0, room.capacity - room.occupied - room.reserved);
    const blocked = ['maintenance', 'unavailable'].includes(room.status);
    for (const v of targets) {
      v.rooms++;
      v.capacity += room.capacity;
      v.occupied += room.occupied;
      v.reserved += room.reserved;
      v.available += blocked ? 0 : free;
      v.blocked += blocked ? free : 0;
      v.maintenance += Number(room.status === 'maintenance');
      v.outstanding += room.outstanding;
      v.overdue += room.overdue;
    }
    for (const [key, v] of months) v.occupied += room.history[key] ?? 0;
  }
  for (const b of data.bookings) {
    const group = groups.get(String(b.room)),
      period = months.get(b.month);
    if (group && period)
      for (const v of [...group, period]) {
        v.requests += b.count;
        v[b.outcome] += b.count;
      }
  }
  for (const p of data.payments) {
    const group = groups.get(String(p.room)),
      period = months.get(p.month);
    if (group && period) for (const v of [...group, period]) v[p.category] += Number(p.cents);
  }
  const period = monthLabel(data.from) + ' – ' + monthLabel(data.to);
  const scope = propertyId ? (properties.get(propertyId)?.name ?? 'Property') : 'All properties';
  const now = 'As of ' + data.today + ' PHT';
  const dates = period + (data.to === data.today.slice(0, 7) ? ' · month to date' : '');
  const occupancy = mode === 'Occupancy',
    bookings = mode === 'Reservations';
  const note = occupancy
    ? 'Monthly rooms only. Occupied slots follow effective leases. Reserved slots include future leases, lease invitations, unleased reservations and payment holds. Blocked slots are unused capacity in maintenance or unavailable rooms.'
    : bookings
      ? 'Requests are grouped by submission month and current status. Conversion is confirmed, checked-in or completed bookings divided by all requests. Direct lease entries are excluded.'
      : 'Verified payments by payment date. Rent includes transient stays. Collections exclude deposits, refunds and test payments. Outstanding and overdue rent cover active leases in the current billing month.';
  const trendNote = occupancy
    ? 'Occupied slots at each month-end, or today for this month, reconstructed from recorded lease dates. Historical capacity is unavailable.'
    : dates + ' · ' + note;
  const metrics = occupancy
    ? [
        [
          'Occupancy',
          percent(rate(total.occupied, total.capacity)),
          total.occupied + ' occupied of ' + total.capacity + ' slots',
        ],
        ['Reserved', total.reserved, 'Future leases and holds'],
        ['Available', total.available, 'Open slots'],
        [
          'Blocked',
          total.blocked,
          total.maintenance + (total.maintenance === 1 ? ' room' : ' rooms') + ' in maintenance',
        ],
      ]
    : bookings
      ? [
          ['Requests', total.requests, total.pending + ' pending review'],
          [
            'Accepted',
            total.accepted,
            percent(rate(total.accepted, total.requests)) + ' conversion',
          ],
          ['Awaiting payment or review', total.payment, total.declined + ' declined'],
          ['Cancelled', total.cancelled, total.expired + ' expired'],
        ]
      : [
          ['Collections', pesos(collections(total)), 'Excludes security deposits'],
          ['Rent and stays', pesos(total.rent), pesos(total.utilities) + ' utilities'],
          ['Deposits', pesos(total.deposits), pesos(total.advances) + ' advances'],
          [
            'Outstanding rent',
            pesos(total.outstanding),
            pesos(total.overdue) + ' overdue · this month',
          ],
        ];
  const headers = occupancy
    ? ['Rooms', 'Capacity', 'Occupied', 'Reserved', 'Available', 'Blocked', 'Occupancy %']
    : bookings
      ? [
          'Requests',
          'Pending',
          'Payment stage',
          'Accepted',
          'Declined',
          'Cancelled',
          'Expired',
          'Conversion %',
        ]
      : ['Rent and stays', 'Utilities', 'Advances', 'Other', 'Deposits', 'Collections'];
  const values = (v: Totals): Value[] =>
    occupancy
      ? [
          v.rooms,
          v.capacity,
          v.occupied,
          v.reserved,
          v.available,
          v.blocked,
          rate(v.occupied, v.capacity),
        ]
      : bookings
        ? [
            v.requests,
            v.pending,
            v.payment,
            v.accepted,
            v.declined,
            v.cancelled,
            v.expired,
            rate(v.accepted, v.requests),
          ]
        : [v.rent, v.utilities, v.advances, v.other, v.deposits, collections(v)].map(
            (n) => n / 100,
          );
  const monetary = (offset: number, count: number) =>
    mode === 'Financial' ? Array.from({ length: count }, (_, i) => i + offset) : [];
  const groupHeaders =
    mode === 'Financial' ? [...headers, 'Outstanding now', 'Overdue now'] : headers;
  const groupValues = (v: Totals) =>
    mode === 'Financial' ? [...values(v), v.outstanding / 100, v.overdue / 100] : values(v);
  const roomList = Array.from(rooms.values());
  if (bookings) roomList.sort((a, b) => b.totals.requests - a.totals.requests);
  const periodNote = (occupancy ? now : dates) + ' · ' + note;
  const tables: Table[] = [
    {
      name: 'Properties',
      note: periodNote,
      headers: ['Property', ...groupHeaders],
      rows: Array.from(properties.values(), (p) => [p.name, ...groupValues(p.totals)]),
      money: monetary(1, groupHeaders.length),
    },
    {
      name: bookings ? 'Room demand' : 'Rooms',
      note: periodNote,
      headers: ['Property', 'Room', ...groupHeaders.slice(occupancy ? 1 : 0)],
      rows: roomList.map((r) => [
        r.property,
        r.label,
        ...groupValues(r.totals).slice(occupancy ? 1 : 0),
      ]),
      money: monetary(2, groupHeaders.length),
    },
    {
      name: 'Monthly trend',
      note: trendNote,
      headers: occupancy ? ['Month', 'Occupied slots'] : ['Month', ...headers],
      rows: Array.from(months, ([m, v]) => [
        monthLabel(m),
        ...(occupancy ? [v.occupied] : values(v)),
      ]),
      money: monetary(1, headers.length),
    },
  ];
  const summary: Table = {
    name: 'Summary',
    note: periodNote,
    headers: ['Measure', 'Value'],
    rows: groupHeaders.map((name, i) => [name, groupValues(total)[i]]),
    money: monetary(1, 1),
  };
  const series = occupancy
    ? ['Occupied slots']
    : bookings
      ? ['Requests', 'Accepted']
      : ['Rent and stays', 'Utilities', 'Advances', 'Other'];
  const measure = occupancy ? 'Occupied slots' : bookings ? 'Total requests' : 'Total collections';
  const chart = Array.from(months, ([m, v]) => ({
    label: monthLabel(m),
    amount: occupancy ? v.occupied : bookings ? v.requests : collections(v),
    values: occupancy
      ? [v.occupied]
      : bookings
        ? [v.requests, v.accepted]
        : [v.rent, v.utilities, v.advances, v.other],
  }));
  return {
    mode,
    scope,
    dates,
    now,
    metrics,
    tables,
    summary,
    series,
    measure,
    chart,
    note,
    trendNote,
    generated: data.generated,
    maximum: Math.max(1, ...chart.flatMap((c) => c.values)),
    roomCount: roomList.length,
  };
}
export type Report = ReturnType<typeof buildReport>;
