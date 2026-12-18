import { buildReport, ReportData } from './report-data';
import { reportWorkbook } from './report-workbook';
import { fromArrayBuffer, loadWorkbook } from '@office-kit/xlsx/io';
import { getSheet, sheetNames } from '@office-kit/xlsx/workbook';
import { getCellByCoord } from '@office-kit/xlsx/worksheet';

const room = {
  id: '3',
  room: '101',
  type: 'bedspace',
  property: '1',
  capacity: 6,
  occupied: 2,
  reserved: 1,
  status: 'available',
  history: { '2026-09': 4, '2026-10': 2 },
  outstanding: 2300,
  overdue: 800,
};
const data: ReportData = {
  today: '2026-10-20',
  generated: '2026-10-20T02:00:00Z',
  from: '2026-08',
  to: '2026-10',
  properties: [
    { id: 1, name: 'House A' },
    { id: 2, name: 'House B' },
  ],
  rooms: [
    room,
    { ...room, id: '4', property: '2', status: 'maintenance' },
    { ...room, id: '5', type: 'transient', outstanding: 0, overdue: 0 },
  ],
  bookings: [
    { room: 3, month: '2026-10', outcome: 'declined', count: 1 },
    { room: 4, month: '2026-09', outcome: 'accepted', count: 3 },
  ],
  payments: [
    { room: 3, month: '2026-10', category: 'rent', cents: '12345' },
    { room: 3, month: '2026-10', category: 'utilities', cents: 55 },
    { room: 3, month: '2026-10', category: 'deposits', cents: 100000 },
    { room: 4, month: '2026-10', category: 'advances', cents: 5000 },
  ],
};
describe('Property reports', () => {
  it('keeps blocked, held and occupied monthly slots separate and zero fills missing months', () => {
    const report = buildReport(data, 'Occupancy', '');
    expect(report.summary.rows.map((row) => row[1])).toEqual([2, 12, 4, 2, 3, 3, 33.3]);
    expect(report.chart.map((b) => b.values[0])).toEqual([0, 8, 4]);
    expect(report.tables[1].headers[2]).toBe('Capacity');
    expect(report.tables[1].rows[0][2]).toBe(6);
  });
  it('ranks rooms by request count and computes conversion on the whole cohort', () => {
    const report = buildReport(data, 'Reservations', '');
    expect(report.tables[1].rows[0].slice(0, 3)).toEqual(['House B', '101', 3]);
    expect(report.summary.rows.at(-1)?.[1]).toBe(75);
    expect(
      buildReport({ ...data, bookings: [] }, 'Reservations', '').summary.rows.at(-1)?.[1],
    ).toBeNull();
  });
  it('filters by property and excludes deposits from collection totals', () => {
    const report = buildReport(data, 'Financial', '1');
    expect(report.summary.rows.map((r) => r[1])).toEqual([123.45, 0.55, 0, 0, 1000, 124, 23, 8]);
    expect(report.tables[0].rows.length).toBe(1);
    expect(report.chart.map((b) => b.amount)).toEqual([0, 0, 12400]);
  });
  it('exports numeric values and the same filtered figures in a readable workbook', async () => {
    const bytes = await reportWorkbook(buildReport(data, 'Financial', '1'));
    const book = await loadWorkbook(fromArrayBuffer(bytes.buffer));
    expect(sheetNames(book)).toEqual(['Summary', 'Properties', 'Rooms', 'Monthly trend']);
    const sheet = getSheet(book, 'Properties')!;
    expect(getCellByCoord(sheet, 'G4')?.value).toBe(124);
    expect(getCellByCoord(sheet, 'A4')?.value).toBe('House A');
  });
});
