import { Workbook, ValueType } from 'exceljs';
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
    const restored = new Workbook();
    await restored.xlsx.load(buffer.buffer);
    expect(restored.worksheets.map((sheet) => sheet.name)).toEqual([
      'Overview',
      'Properties',
      'Collection trend',
    ]);
    const summary = restored.getWorksheet('Overview')!,
      properties = restored.getWorksheet('Properties')!,
      trend = restored.getWorksheet('Collection trend')!;
    expect(summary.getCell('A6').value).toBe(1900.75);
    expect(summary.getCell('C6').value).toBe(2000);
    expect(summary.getCell('E6').value).toBe(3900.75);
    expect(summary.getCell('C13').value).toBe(100);
    expect(summary.getCell('A5').value).toBe('Collections excluding security deposits');
    expect(summary.getCell('A11').value).toBe('Utilities collected');
    expect(summary.getCell('C11').value).toBe(500.5);
    expect(summary.getCell('C12').value).toBe(0);
    expect(summary.getCell('C14').value).toBe(2000);
    expect(summary.getCell('C15').value).toBe(3900.75);
    for (const cell of ['A5', 'C5', 'E5', 'A6', 'C6', 'E6', 'A18', 'C18', 'E18', 'A19', 'C19', 'E19']) {
      expect(summary.getCell(cell).alignment.horizontal).toBe('center');
    }
    expect(properties.getCell('F5').value).toBe('Utilities collected (PHP)');
    expect(trend.getCell('F5').value).toBe('Collections excluding security deposits (PHP)');
    expect(summary.getCell('A6').numFmt).toContain('₱');
    expect(summary.getCell('A1').font.color?.argb).toBe('FFFFFFFF');
    expect(summary.getCell('A1').fill).toMatchObject({ fgColor: { argb: 'FF155E59' } });
    expect(properties.getColumn(1).width).toBeGreaterThan(30);
    expect(properties.getCell('A6').type).toBe(ValueType.String);
    expect(properties.getCell('A6').formula).toBeUndefined();
    expect(properties.getCell('A7').value).toContain('Unassigned');
    expect(properties.getCell('E7').value).toBe(300);
    expect(properties.getCell('E8').value).toBe(1300.25);
    expect(properties.getCell('F8').value).toBe(500.5);
    expect(properties.getCell('H8').value).toBe(100);
    expect(properties.getCell('I8').value).toBe(2000);
    expect(properties.getCell('J8').value).toBe(3900.75);
    expect(properties.autoFilter).toBe('A5:J7');
    expect(properties.views[0]).toMatchObject({
      state: 'frozen',
      xSplit: 1,
      ySplit: 5,
      showGridLines: false,
    });
    expect(properties.pageSetup.orientation).toBe('landscape');
    expect(trend.getCell('C11').value).toBe(500.5);
    expect(trend.getCell('E11').value).toBe(100);
    expect(trend.getCell('F11').value).toBe(1900.75);
    expect(summary.getCell('A2').value).toContain('2026-11-24');
    expect(summary.getCell('A26').value).toContain('1 paid record(s) unassigned');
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
      summary = workbook.getWorksheet('Overview')!;
    expect(summary.getCell('F10').value).toBe('Unavailable');
    expect(summary.getCell('F11').value).toBe('Unavailable');
    expect(summary.getCell('C19').value).toBe('Unavailable');
    expect(workbook.getWorksheet('Properties')!.getCell('C6').value).toBe('Unknown');
    expect(summary.getCell('A2').value).toContain('Oct 2026');
    expect(summary.getCell('D9').value).toContain('Nov 2026');
  });
  it('produces a readable empty portfolio report without fabricated property records', async () => {
    const report = buildOwnerReport([], [], [], [], [], [], '2026-11', now);
    const workbook = new Workbook();
    await workbook.xlsx.load((await ownerReportExcel(report, '2026-11', now)).buffer);
    expect(workbook.getWorksheet('Overview')!.getCell('A6').value).toBe(0);
    const properties = workbook.getWorksheet('Properties')!;
    expect(properties.getCell('A6').value).toContain('No properties');
    expect(properties.getCell('A7').value).toBe('Portfolio totals');
    expect(properties.autoFilter).toBeUndefined();
  });
});
