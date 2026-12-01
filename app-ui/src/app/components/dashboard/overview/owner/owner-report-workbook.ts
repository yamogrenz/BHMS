import { workbookToBytes } from '@office-kit/xlsx/io';
import { setCellAlignment, setCellNumberFormat, setCellStyle, type Border } from '@office-kit/xlsx/styles';
import { addDefinedName, addWorksheet, createWorkbook, type Workbook } from '@office-kit/xlsx/workbook';
import {
  setAutoFilter,
  mergeCells,
  setCell,
  setColumnWidths,
  setDefaultRowHeight,
  setFreezePanes,
  setRowHeight,
  type Worksheet,
} from '@office-kit/xlsx/worksheet';
import type { Cell } from '@office-kit/xlsx/cell';
import { buildOwnerReport, monthLabel } from './owner-overview.data';

type OwnerReport = ReturnType<typeof buildOwnerReport>;
const colors = {
  teal: 'FF155E59',
  ink: 'FF183C42',
  muted: 'FF61757D',
  mint: 'FFEAF5EF',
  blue: 'FFEDF3FF',
  amber: 'FFFFF3DF',
  line: 'FFDCE7E3',
  white: 'FFFFFFFF',
};
const currency = '"₱"#,##0.00;[Red]("₱"#,##0.00);"₱"0.00';
const border: Border = { bottom: { style: 'thin', color: { rgb: colors.line } } };
function paint(workbook: Workbook, cell: Cell, background: string, bold = false, size = 11, color = colors.ink): void {
  setCellStyle(workbook, cell, {
    fill: { kind: 'pattern', patternType: 'solid', fgColor: { rgb: background } },
    font: { name: 'Calibri', size, bold, color: { rgb: color } },
    alignment: { vertical: 'center', wrapText: true },
    border,
  });
}
function merged(
  workbook: Workbook,
  sheet: Worksheet,
  row: number,
  first: number,
  last: number,
  text: string | number,
  background = colors.white,
  bold = false,
  size = 11,
  color = colors.ink,
): Cell {
  if (last > first) mergeCells(sheet, { minRow: row, maxRow: row, minCol: first, maxCol: last });
  const cell = setCell(sheet, row, first, text);
  paint(workbook, cell, background, bold, size, color);
  return cell;
}
function setup(
  workbook: Workbook,
  name: string,
  widths: number[],
  title: string,
  subtitle: string,
): Worksheet {
  const sheet = addWorksheet(workbook, name);
  sheet.views = [{ workbookViewId: 0, showGridLines: false }];
  sheet.sheetProperties = { pageSetUpPr: { fitToPage: true } };
  sheet.pageSetup = { paperSize: 9, orientation: 'landscape', fitToWidth: 1, fitToHeight: 0 };
  sheet.pageMargins = { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 };
  sheet.headerFooter = { oddFooter: 'KALIrent | Collection report &RPage &P of &N' };
  setDefaultRowHeight(sheet, 24);
  setColumnWidths(sheet, widths);
  merged(workbook, sheet, 1, 1, widths.length, title, colors.teal, true, 23, colors.white);
  setRowHeight(sheet, 1, 42);
  merged(workbook, sheet, 2, 1, widths.length, subtitle, colors.mint, false, 11, colors.teal);
  setRowHeight(sheet, 2, 30);
  return sheet;
}
function note(
  workbook: Workbook,
  sheet: Worksheet,
  row: number,
  columns: number,
  text: string,
  background = colors.white,
): void {
  merged(workbook, sheet, row, 1, columns, text, background, false, 10, colors.muted);
  setRowHeight(sheet, row, 32);
}
function tableHeader(workbook: Workbook, sheet: Worksheet, row: number, labels: string[]): void {
  labels.forEach((label, i) => {
    paint(workbook, setCell(sheet, row, i + 1, label), colors.teal, true, 11, colors.white);
  });
  setRowHeight(sheet, row, 36);
}

/** An Excel workbook: numeric money cells, no formulas or links from user-supplied names. */
export function buildOwnerWorkbook(
  report: OwnerReport,
  month: string,
  generatedAt = new Date(),
): Workbook {
  const workbook = createWorkbook();
  workbook.properties = {
    creator: 'KALIrent',
    title: 'Owner collection report',
    subject: monthLabel(month) + ' verified collections',
    created: generatedAt.toISOString(),
    modified: generatedAt.toISOString(),
  };
  const period = monthLabel(month);
  const timestamp = new Intl.DateTimeFormat('en-PH', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Manila',
  }).format(generatedAt);
  const summary = setup(
    workbook,
    'Overview',
    [32, 23, 23, 26, 23, 24],
    'KALIrent | Collection report',
    'Collections: ' +
      period +
      '  •  Current balances and capacity as of ' +
      report.today +
      ' (PHT)',
  );
  note(
    workbook,
    summary,
    3,
    6,
    'Downloaded ' +
      timestamp +
      ' PHT • Verified paid records only • Amounts in Philippine pesos (PHP)',
  );
  const highlights = [
    ['Collections excluding security deposits', report.collections, colors.mint],
    ['Security deposits received', report.deposits, colors.blue],
    ['Total collections', report.receipts, colors.amber],
  ] as const;
  highlights.forEach(([label, value, background], i) => {
    const start = i * 2 + 1;
    const title = merged(workbook, summary, 5, start, start + 1, label, background, true, 11, colors.muted);
    setCellAlignment(workbook, title, { horizontal: 'center', vertical: 'center', wrapText: true });
    const amount = merged(workbook, summary, 6, start, start + 1, value, background, true, 24, colors.teal);
    setCellNumberFormat(workbook, amount, currency);
    setCellAlignment(workbook, amount, { horizontal: 'center', vertical: 'center', wrapText: true });
  });
  setRowHeight(summary, 5, 32);
  setRowHeight(summary, 6, 44);
  merged(
    workbook,
    summary,
    7,
    1,
    6,
    period + ' • ' + report.paidCount + ' verified receipt(s). Collections include utilities and reservation advances; security deposits are separate.',
    colors.white,
    false,
    10,
    colors.muted,
  );
  merged(
    workbook,
    summary,
    9,
    1,
    3,
    'Collections breakdown • ' + period,
    colors.teal,
    true,
    12,
    colors.white,
  );
  merged(
    workbook,
    summary,
    9,
    4,
    6,
    'Current rent balances • ' + monthLabel(report.currentMonth),
    colors.teal,
    true,
    12,
    colors.white,
  );
  const breakdown: [string, number, boolean][] = [
    ['Rent & stays', report.rent, false],
    ['Utilities collected', report.utilities, false],
    ['Other collections', report.other, false],
    ['Reservation advances', report.advances, false],
    ['Security deposits received', report.deposits, false],
    ['Total collections', report.receipts, true],
  ];
  breakdown.forEach(([label, value, total], i) => {
    const row = i + 10,
      background = total ? colors.mint : i % 2 ? 'FFF7FAF9' : colors.white;
    merged(workbook, summary, row, 1, 2, label, background, total);
    const amount = merged(workbook, summary, row, 3, 3, value, background, total);
    setCellNumberFormat(workbook, amount, currency);
    setCellAlignment(workbook, amount, { horizontal: 'right', vertical: 'center' });
  });
  const balances: [string, number | string, boolean][] = [
    ['Outstanding rent', report.incompleteBalances ? 'Unavailable' : report.outstanding, true],
    ['Overdue rent', report.incompleteBalances ? 'Unavailable' : report.overdue, true],
    ['Active monthly rent', report.runRate, true],
    ['Active leases', report.activeLeases, false],
    ['Verified receipts', report.paidCount, false],
    ['Properties', report.byProperty.length, false],
  ];
  balances.forEach(([label, value, money], i) => {
    const row = i + 10,
      background = i === 1 ? colors.amber : i % 2 ? 'FFF7FAF9' : colors.white;
    merged(workbook, summary, row, 4, 5, label, background);
    const cell = merged(workbook, summary, row, 6, 6, value, background, true);
    if (money && typeof value === 'number') setCellNumberFormat(workbook, cell, currency);
    setCellAlignment(workbook, cell, { horizontal: 'right', vertical: 'center' });
  });
  const capacity = [
    ['Rooms', report.rooms],
    [
      'Filled / total monthly slots',
      report.capacityComplete ? report.filled + ' / ' + report.total : 'Unavailable',
    ],
    ['Open monthly slots', report.capacityComplete ? report.available : 'Unavailable'],
  ] as const;
  capacity.forEach(([label, value], i) => {
    const col = i * 2 + 1;
    const title = merged(workbook, summary, 18, col, col + 1, label, colors.blue, true, 11, colors.muted);
    setCellAlignment(workbook, title, { horizontal: 'center', vertical: 'center', wrapText: true });
    const amount = merged(workbook, summary, 19, col, col + 1, value, colors.blue, true, 20, colors.teal);
    setCellAlignment(workbook, amount, { horizontal: 'center', vertical: 'center', wrapText: true });
  });
  setRowHeight(summary, 19, 38);
  merged(workbook, summary, 22, 1, 6, 'Report notes & data quality', colors.teal, true, 12, colors.white);
  const notes = [
    'Collections use the payment date in Philippine time, not the billing month. Pending, failed, refunded and test records are excluded.',
    'Current balances and capacity are live snapshots, not historical month-end figures. Active monthly rent is lease rent, not cash received. Transient rooms are excluded from monthly slot capacity.',
    'Utilities are reimbursements collected, not a statement of earnings. Monthly reservation advances are credited toward rent; transient reservation payments are included in stays. Security deposits are not income. Provider payments, expenses, net profit and refunds by settlement date are not tracked.',
    report.unmatched +
      ' paid record(s) unassigned to a property • ' +
      report.excludedPaid +
      ' invalid or future-dated paid record(s) excluded • ' +
      report.testPayments +
      ' test record(s) excluded in the selected month.',
    report.incompleteBalances
      ? 'Some current lease balances are incomplete. Outstanding and overdue figures are unavailable; review the leases before relying on these figures.'
      : 'Current lease balances are complete for this snapshot.',
    report.capacityComplete
      ? 'Monthly slot capacity is complete for this snapshot. Open slots in maintenance rooms may not be bookable.'
      : 'Some monthly room capacities are unknown. Unavailable values are not zero; review the room inventory.',
  ];
  notes.forEach((text, i) => note(workbook, summary, 23 + i, 6, text, i >= 3 ? colors.mint : colors.white));
  setRowHeight(summary, 25, 48);
  addDefinedName(workbook, { name: '_xlnm.Print_Area', scope: 0, value: 'Overview!$A$1:$F$28' });

  const properties = setup(
    workbook,
    'Properties',
    [38, 10, 14, 14, 23, 23, 23, 23, 23, 23],
    'Property collections',
    period + ' collections • Capacity is current as of ' + report.today + ' PHT',
  );
  note(
    workbook,
    properties,
    3,
    10,
    'Utilities and reservation advances are shown separately from rent. Total collections includes security deposits. Open / total slots cover monthly rooms.',
  );
  tableHeader(workbook, properties, 5, [
    'Property',
    'Rooms',
    'Open slots',
    'Total slots',
    'Rent & stays (PHP)',
    'Utilities collected (PHP)',
    'Other collections (PHP)',
    'Reservation advances (PHP)',
    'Security deposits (PHP)',
    'Total collections (PHP)',
  ]);
  let row = 6;
  function propertyRow(values: (string | number)[], total = false): void {
    values.forEach((value, i) => {
      const cell = setCell(properties, row, i + 1, value);
      paint(workbook, cell, total ? colors.mint : row % 2 ? 'FFF7FAF9' : colors.white, total);
      if (i >= 4) setCellNumberFormat(workbook, cell, currency);
      setCellAlignment(workbook, cell, {
        vertical: 'center',
        horizontal: i === 0 ? 'left' : 'right',
        wrapText: true,
      });
    });
    setRowHeight(properties, row, total ? 32 : 30);
    row++;
  }
  report.byProperty.forEach((p) =>
    propertyRow([
      p.name,
      p.rooms,
      p.available ?? 'Unknown',
      p.total ?? 'Unknown',
      p.rent,
      p.utilities,
      p.other,
      p.advances,
      p.deposits,
      p.receipts,
    ]),
  );
  if (report.unmatched) {
    const fields = ['rent', 'utilities', 'other', 'advances', 'deposits', 'receipts'] as const;
    const unassigned = fields.map(field => Math.round((report[field] - report.byProperty.reduce((sum, p) => sum + p[field], 0)) * 100) / 100);
    propertyRow([
      'Unassigned property (' + report.unmatched + ' receipt(s))',
      '—', '—', '—', ...unassigned,
    ]);
  }
  const lastDataRow = row - 1;
  if (lastDataRow >= 6) setAutoFilter(properties, { ref: 'A5:J' + lastDataRow, filterColumns: [] });
  else note(workbook, properties, row++, 10, 'No properties or paid records for this report.');
  propertyRow(
    [
      'Portfolio totals',
      report.rooms,
      report.capacityComplete ? report.available : 'Unknown',
      report.capacityComplete ? report.total : 'Unknown',
      report.rent,
      report.utilities,
      report.other,
      report.advances,
      report.deposits,
      report.receipts,
    ],
    true,
  );
  note(
    workbook,
    properties,
    row + 1,
    10,
    'Unassigned receipts remain in portfolio totals. Unknown capacity is not zero. See Overview for scope, current balances and exclusions.',
  );
  setFreezePanes(properties, 'B6');
  addDefinedName(workbook, { name: '_xlnm.Print_Titles', scope: 1, value: 'Properties!$1:$5' });
  addDefinedName(workbook, { name: '_xlnm.Print_Area', scope: 1, value: 'Properties!$A$1:$J$' + (row + 1) });

  const trend = setup(
    workbook,
    'Collection trend',
    [26, 24, 24, 24, 24, 30],
    'Six-month collection trend',
    'Six months ending ' + period + ' • Verified collections • PHP',
  );
  note(
    workbook,
    trend,
    3,
    6,
    'Collections by payment date: rent & stays, utility reimbursements, other collections and reservation advances. Security deposits are excluded. These are not profit figures.',
  );
  tableHeader(workbook, trend, 5, [
    'Month',
    'Rent & stays (PHP)',
    'Utilities collected (PHP)',
    'Other collections (PHP)',
    'Reservation advances (PHP)',
    'Collections excluding security deposits (PHP)',
  ]);
  report.trend.forEach((point, i) => {
    [
      point.label,
      point.rent,
      point.utilities,
      point.other,
      point.advances,
      point.collections,
    ].forEach((value, col) => {
      const cell = setCell(trend, i + 6, col + 1, value);
      paint(
        workbook,
        cell,
        point.month === month ? colors.mint : i % 2 ? 'FFF7FAF9' : colors.white,
        point.month === month,
      );
      if (col > 0) setCellNumberFormat(workbook, cell, currency);
    });
    setRowHeight(trend, i + 6, 30);
  });
  setAutoFilter(trend, { ref: 'A5:F11', filterColumns: [] });
  setFreezePanes(trend, 'A6');
  addDefinedName(workbook, { name: '_xlnm.Print_Titles', scope: 2, value: "'Collection trend'!$1:$5" });
  addDefinedName(workbook, { name: '_xlnm.Print_Area', scope: 2, value: "'Collection trend'!$A$1:$F$11" });
  return workbook;
}

export async function ownerReportExcel(
  report: OwnerReport,
  month: string,
  generatedAt = new Date(),
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = await workbookToBytes(buildOwnerWorkbook(report, month, generatedAt));
  return new Uint8Array(bytes);
}
