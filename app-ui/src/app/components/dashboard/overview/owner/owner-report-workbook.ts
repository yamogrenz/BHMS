import { Workbook, Worksheet, Cell, Fill, Borders } from 'exceljs';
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
const fill = (argb: string): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const border: Partial<Borders> = { bottom: { style: 'thin', color: { argb: colors.line } } };
function paint(cell: Cell, background: string, bold = false, size = 11, color = colors.ink): void {
  cell.fill = fill(background);
  cell.font = { name: 'Calibri', size, bold, color: { argb: color } };
  cell.alignment = { vertical: 'middle', wrapText: true };
  cell.border = border;
}
function merged(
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
  if (last > first) sheet.mergeCells(row, first, row, last);
  const cell = sheet.getCell(row, first);
  cell.value = text;
  paint(cell, background, bold, size, color);
  return cell;
}
function setup(
  workbook: Workbook,
  name: string,
  widths: number[],
  title: string,
  subtitle: string,
): Worksheet {
  const sheet = workbook.addWorksheet(name, {
    properties: { defaultRowHeight: 24 },
    views: [{ state: 'frozen', ySplit: 5, showGridLines: false }],
    pageSetup: {
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.4, bottom: 0.4, header: 0.2, footer: 0.2 },
    },
  });
  widths.forEach((width, i) => {
    sheet.getColumn(i + 1).width = width;
  });
  merged(sheet, 1, 1, widths.length, title, colors.teal, true, 23, colors.white);
  sheet.getRow(1).height = 42;
  merged(sheet, 2, 1, widths.length, subtitle, colors.mint, false, 11, colors.teal);
  sheet.getRow(2).height = 30;
  sheet.headerFooter.oddFooter = 'KALIrent | Collection report &RPage &P of &N';
  return sheet;
}
function note(
  sheet: Worksheet,
  row: number,
  columns: number,
  text: string,
  background = colors.white,
): void {
  merged(sheet, row, 1, columns, text, background, false, 10, colors.muted);
  sheet.getRow(row).height = 32;
}
function tableHeader(sheet: Worksheet, row: number, labels: string[]): void {
  labels.forEach((label, i) => {
    const cell = sheet.getCell(row, i + 1);
    cell.value = label;
    paint(cell, colors.teal, true, 11, colors.white);
  });
  sheet.getRow(row).height = 36;
}

/** An Excel workbook: numeric money cells, no formulas or links from user-supplied names. */
export function buildOwnerWorkbook(
  report: OwnerReport,
  month: string,
  generatedAt = new Date(),
): Workbook {
  const workbook = new Workbook();
  workbook.creator = 'KALIrent';
  workbook.title = 'Owner collection report';
  workbook.subject = monthLabel(month) + ' verified collections';
  workbook.created = generatedAt;
  workbook.modified = generatedAt;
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
  summary.views = [{ showGridLines: false }];
  note(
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
    const title = merged(summary, 5, start, start + 1, label, background, true, 11, colors.muted);
    title.alignment = { ...title.alignment, horizontal: 'center' };
    const amount = merged(summary, 6, start, start + 1, value, background, true, 24, colors.teal);
    amount.numFmt = currency;
    amount.alignment = { ...amount.alignment, horizontal: 'center' };
  });
  summary.getRow(5).height = 32;
  summary.getRow(6).height = 44;
  merged(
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
    merged(summary, row, 1, 2, label, background, total);
    const amount = merged(summary, row, 3, 3, value, background, total);
    amount.numFmt = currency;
    amount.alignment = { horizontal: 'right', vertical: 'middle' };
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
    merged(summary, row, 4, 5, label, background);
    const cell = merged(summary, row, 6, 6, value, background, true);
    if (money && typeof value === 'number') cell.numFmt = currency;
    cell.alignment = { horizontal: 'right', vertical: 'middle' };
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
    const title = merged(summary, 18, col, col + 1, label, colors.blue, true, 11, colors.muted);
    title.alignment = { ...title.alignment, horizontal: 'center' };
    const amount = merged(summary, 19, col, col + 1, value, colors.blue, true, 20, colors.teal);
    amount.alignment = { ...amount.alignment, horizontal: 'center' };
  });
  summary.getRow(19).height = 38;
  merged(summary, 22, 1, 6, 'Report notes & data quality', colors.teal, true, 12, colors.white);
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
  notes.forEach((text, i) => note(summary, 23 + i, 6, text, i >= 3 ? colors.mint : colors.white));
  summary.getRow(25).height = 48;
  summary.pageSetup.printArea = 'A1:F28';

  const properties = setup(
    workbook,
    'Properties',
    [38, 10, 14, 14, 23, 23, 23, 23, 23, 23],
    'Property collections',
    period + ' collections • Capacity is current as of ' + report.today + ' PHT',
  );
  note(
    properties,
    3,
    10,
    'Utilities and reservation advances are shown separately from rent. Total collections includes security deposits. Open / total slots cover monthly rooms.',
  );
  tableHeader(properties, 5, [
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
      const cell = properties.getCell(row, i + 1);
      cell.value = value;
      paint(cell, total ? colors.mint : row % 2 ? 'FFF7FAF9' : colors.white, total);
      if (i >= 4) cell.numFmt = currency;
      cell.alignment = {
        vertical: 'middle',
        horizontal: i === 0 ? 'left' : 'right',
        wrapText: true,
      };
    });
    properties.getRow(row).height = total ? 32 : 30;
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
  if (lastDataRow >= 6) properties.autoFilter = { from: 'A5', to: 'J' + lastDataRow };
  else note(properties, row++, 10, 'No properties or paid records for this report.');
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
    properties,
    row + 1,
    10,
    'Unassigned receipts remain in portfolio totals. Unknown capacity is not zero. See Overview for scope, current balances and exclusions.',
  );
  properties.views = [{ state: 'frozen', xSplit: 1, ySplit: 5, showGridLines: false }];
  properties.pageSetup.printTitlesRow = '1:5';
  properties.pageSetup.printArea = 'A1:J' + (row + 1);

  const trend = setup(
    workbook,
    'Collection trend',
    [26, 24, 24, 24, 24, 30],
    'Six-month collection trend',
    'Six months ending ' + period + ' • Verified collections • PHP',
  );
  note(
    trend,
    3,
    6,
    'Collections by payment date: rent & stays, utility reimbursements, other collections and reservation advances. Security deposits are excluded. These are not profit figures.',
  );
  tableHeader(trend, 5, [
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
      const cell = trend.getCell(i + 6, col + 1);
      cell.value = value;
      paint(
        cell,
        point.month === month ? colors.mint : i % 2 ? 'FFF7FAF9' : colors.white,
        point.month === month,
      );
      if (col > 0) cell.numFmt = currency;
    });
    trend.getRow(i + 6).height = 30;
  });
  trend.autoFilter = 'A5:F11';
  trend.pageSetup.printTitlesRow = '1:5';
  trend.pageSetup.printArea = 'A1:F11';
  return workbook;
}

export async function ownerReportExcel(
  report: OwnerReport,
  month: string,
  generatedAt = new Date(),
): Promise<Uint8Array<ArrayBuffer>> {
  const buffer = await buildOwnerWorkbook(report, month, generatedAt).xlsx.writeBuffer();
  return new Uint8Array(buffer);
}
