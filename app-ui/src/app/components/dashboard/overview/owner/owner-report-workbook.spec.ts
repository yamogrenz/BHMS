import { fromArrayBuffer, loadWorkbook } from '@office-kit/xlsx/io';
import { getCellAlignment, getCellFill, getCellFont, getCellNumberFormat } from '@office-kit/xlsx/styles';
import { getDefinedName, getSheet, sheetNames } from '@office-kit/xlsx/workbook';
import { getCellByCoord, getColumnDimension, getRowDimension } from '@office-kit/xlsx/worksheet';
import { buildOwnerReport, ReportPayment } from './owner-overview.data';
import { buildOwnerWorkbook, ownerReportExcel } from './owner-report-workbook';

describe('Formatted owner collection workbook', () => {
  const now = new Date('2026-11-24T04:30:00Z');
  const payment = (
    id: number,
    payment_for: string,
    amount: number,
    boarding_house_id = 1,
  ): ReportPayment => ({
    id,
    payment_for,
    amount,
    boarding_house_id,
    payment_status: 'paid',
    paid_at: '2026-11-10T04:00:00Z',
    created_at: '2026-11-09T04:00:00Z',
  });
  it('round-trips a genuine XLSX with numeric PHP cells, colors, frozen headers and reconciled property totals', async () => {
    const report = buildOwnerReport(
      [{ id: 1, name: '=HYPERLINK("https://example.invalid")' }],
      [{ id: 1, boarding_house_id: 1, capacity: 5, available_slots: 3, status: 'available' }],
      [
        payment(1, 'rent', 1000.25),
        payment(2, 'utility', 500.5),
        payment(3, 'deposit', 2000),
        payment(4, 'rent', 300, 999),
        payment(5, 'reservation', 100),
        { ...payment(6, 'rent', 9000), payment_status: 'pending' },
        { ...payment(7, 'rent', 9000), gateway_livemode: false },
      ],
      [],
      [],
      [],
      '2026-11',
      now,
    );
    const buffer = await ownerReportExcel(report, '2026-11', now);
    expect(Array.from(buffer.slice(0, 2))).toEqual([80, 75]);
    const restored = await loadWorkbook(fromArrayBuffer(buffer));
    expect(sheetNames(restored)).toEqual([
      'Overview',
      'Properties',
      'Collection trend',
    ]);
    const summary = getSheet(restored, 'Overview')!,
      properties = getSheet(restored, 'Properties')!,
      trend = getSheet(restored, 'Collection trend')!;
    expect(getCellByCoord(summary, 'A6')?.value).toBe(1900.75);
    expect(getCellByCoord(summary, 'C6')?.value).toBe(2000);
    expect(getCellByCoord(summary, 'E6')?.value).toBe(3900.75);
    expect(getCellByCoord(summary, 'C13')?.value).toBe(100);
    expect(getCellByCoord(summary, 'A5')?.value).toBe('Collections excluding security deposits');
    expect(getCellByCoord(summary, 'A11')?.value).toBe('Utilities collected');
    expect(getCellByCoord(summary, 'C11')?.value).toBe(500.5);
    expect(getCellByCoord(summary, 'C12')?.value).toBe(0);
    expect(getCellByCoord(summary, 'C14')?.value).toBe(2000);
    expect(getCellByCoord(summary, 'C15')?.value).toBe(3900.75);
    for (const cell of ['A5', 'C5', 'E5', 'A6', 'C6', 'E6', 'A18', 'C18', 'E18', 'A19', 'C19', 'E19']) {
      expect(getCellAlignment(restored, getCellByCoord(summary, cell)!).horizontal).toBe('center');
    }
    expect(getCellByCoord(properties, 'F5')?.value).toBe('Utilities collected (PHP)');
    expect(getCellByCoord(trend, 'F5')?.value).toBe('Collections excluding security deposits (PHP)');
    expect(getCellNumberFormat(restored, getCellByCoord(summary, 'A6')!)).toContain('₱');
    expect(getCellFont(restored, getCellByCoord(summary, 'A1')!).color?.rgb).toBe('FFFFFFFF');
    expect(getCellFill(restored, getCellByCoord(summary, 'A1')!)).toMatchObject({ fgColor: { rgb: 'FF155E59' } });
    expect(getColumnDimension(properties, 1)?.width).toBeGreaterThan(30);
    expect(getCellByCoord(properties, 'A6')?.value).toBe('=HYPERLINK("https://example.invalid")');
    expect(getCellByCoord(properties, 'A6')?.hyperlinkId).toBeUndefined();
    expect(getCellByCoord(properties, 'A7')?.value).toContain('Unassigned');
    expect(getCellByCoord(properties, 'E7')?.value).toBe(300);
    expect(getCellByCoord(properties, 'E8')?.value).toBe(1300.25);
    expect(getCellByCoord(properties, 'F8')?.value).toBe(500.5);
    expect(getCellByCoord(properties, 'H8')?.value).toBe(100);
    expect(getCellByCoord(properties, 'I8')?.value).toBe(2000);
    expect(getCellByCoord(properties, 'J8')?.value).toBe(3900.75);
    expect(properties.autoFilter?.ref).toBe('A5:J7');
    expect(properties.views[0]).toMatchObject({
      showGridLines: false,
      pane: { state: 'frozen', xSplit: 1, ySplit: 5 },
    });
    expect(properties.pageSetup?.orientation).toBe('landscape');
    expect(properties.mergedCells).toContainEqual({ minRow: 1, minCol: 1, maxRow: 1, maxCol: 10 });
    expect(getDefinedName(restored, '_xlnm.Print_Area', 1)?.value).toContain('$A$1:$J$10');
    expect(getDefinedName(restored, '_xlnm.Print_Titles', 1)?.value).toContain('$1:$5');
    expect(getCellByCoord(trend, 'C11')?.value).toBe(500.5);
    expect(getCellByCoord(trend, 'E11')?.value).toBe(100);
    expect(getCellByCoord(trend, 'F11')?.value).toBe(1900.75);
    expect(getCellByCoord(summary, 'A2')?.value).toContain('2026-11-24');
    expect(getCellByCoord(summary, 'A26')?.value).toContain('1 paid record(s) unassigned');
  });
  it('opens the property export on its formatted breakdown and makes space for long names', async () => {
    const name = 'Garden House and Residences near the University of the Philippines, Main Building';
    const report = buildOwnerReport([{ id: 1, name }], [], [
      payment(1, 'rent', 2500), payment(2, 'utility', 100.75), payment(3, 'deposit', 500),
    ], [], [], [], '2026-11', now);
    const buffer = await ownerReportExcel(report, '2026-11', now, 'Properties');
    const workbook = await loadWorkbook(fromArrayBuffer(buffer));
    expect(workbook.bookViews?.[0].activeTab).toBe(1);
    const sheet = getSheet(workbook, 'Properties')!;
    expect(getCellByCoord(sheet, 'A1')?.value).toContain('Property performance');
    expect(getCellByCoord(sheet, 'A2')?.value).toContain('Nov 2026');
    expect(getCellByCoord(sheet, 'A4')?.value).toBe(2600.75);
    expect(getCellByCoord(sheet, 'E4')?.value).toBe(500);
    expect(getCellByCoord(sheet, 'H4')?.value).toBe(3100.75);
    expect(getCellNumberFormat(workbook, getCellByCoord(sheet, 'H4')!)).toContain('₱');
    expect(getCellByCoord(sheet, 'A6')?.value).toBe(name);
    expect(getRowDimension(sheet, 6)?.height).toBeGreaterThan(40);
    expect(getCellByCoord(sheet, 'J7')?.value).toBe(3100.75);
  });
  it('preserves unavailable capacity and balances instead of presenting them as zero', () => {
    const report = buildOwnerReport(
      [{ id: 1, name: 'Test property' }],
      [{ id: 1, boarding_house_id: 1, capacity: 5, status: 'available' }],
      [],
      [
        {
          id: 1,
          room_number: '101',
          boarding_house_name: 'Test property',
          monthly_rate: 1000,
          status: 'active',
          start_date: '2026-11-01',
        },
      ],
      [],
      [],
      '2026-10',
      now,
    );
    const workbook = buildOwnerWorkbook(report, '2026-10', now),
      summary = getSheet(workbook, 'Overview')!;
    expect(getCellByCoord(summary, 'F10')?.value).toBe('Unavailable');
    expect(getCellByCoord(summary, 'F11')?.value).toBe('Unavailable');
    expect(getCellByCoord(summary, 'C19')?.value).toBe('Unavailable');
    expect(getCellByCoord(getSheet(workbook, 'Properties')!, 'C6')?.value).toBe('Unknown');
    expect(getCellByCoord(summary, 'A2')?.value).toContain('Oct 2026');
    expect(getCellByCoord(summary, 'D9')?.value).toContain('Nov 2026');
  });
  it('produces a readable empty portfolio report without fabricated property records', async () => {
    const report = buildOwnerReport([], [], [], [], [], [], '2026-11', now);
    const workbook = await loadWorkbook(fromArrayBuffer(await ownerReportExcel(report, '2026-11', now)));
    expect(getCellByCoord(getSheet(workbook, 'Overview')!, 'A6')?.value).toBe(0);
    const properties = getSheet(workbook, 'Properties')!;
    expect(getCellByCoord(properties, 'A6')?.value).toContain('No properties');
    expect(getCellByCoord(properties, 'A7')?.value).toBe('Portfolio totals');
    expect(properties.autoFilter).toBeUndefined();
  });
});
