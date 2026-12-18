import { makeBarChart, makeBarSeries, makeChartSpace, type BarSeries } from '@office-kit/xlsx/chart';
import { addChartAt } from '@office-kit/xlsx/drawing';
import { workbookToBytes } from '@office-kit/xlsx/io';
import { setCellAlignment, setCellNumberFormat, setCellStyle, type Border } from '@office-kit/xlsx/styles';
import { addDefinedName, addWorksheet, createWorkbook, setActiveSheet, type Workbook } from '@office-kit/xlsx/workbook';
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
export type OwnerReportSheet = 'Overview' | 'Properties' | 'Collection trend';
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
export function paint(workbook: Workbook, cell: Cell, background: string, bold = false, size = 11, color = colors.ink): void {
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
export function setup(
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
export function tableHeader(workbook: Workbook, sheet: Worksheet, row: number, labels: string[]): void {
  labels.forEach((label, i) => {
    paint(workbook, setCell(sheet, row, i + 1, label), colors.teal, true, 11, colors.white);
  });
  setRowHeight(sheet, row, 36);
}

function addCollectionTrend(
  workbook: Workbook,
  report: Pick<OwnerReport, 'trend' | 'currentMonth' | 'collections'>,
  month: string,
): void {
  const sheetName = 'Collection trend';
  const firstMonthRow = 6;
  const lastMonthRow = firstMonthRow + report.trend.length - 1;
  const period = monthLabel(month);
  const start = report.trend[0]?.label ?? period;
  const end = month === report.currentMonth ? period + ' to date' : period;
  const trend = setup(workbook, sheetName, [22, 21, 21, 21, 23, 29],
    'KALIrent | Monthly collection data', start + ' – ' + end + ' • Verified payments • Philippine time');

  const categories = [
    { key: 'rent', label: 'Rent & stays', col: 'B', color: '187C6E', heading: 'Rent & stays (PHP)' },
    { key: 'utilities', label: 'Utilities', col: 'C', color: '668FD1', heading: 'Utilities collected (PHP)' },
    { key: 'other', label: 'Other', col: 'D', color: '9A7DB7', heading: 'Other collections (PHP)' },
    { key: 'advances', label: 'Reservation advances', col: 'E', color: 'D4A447', heading: 'Reservation advances (PHP)' },
  ] as const;
  const totals = ([...categories.map(category => category.key), 'collections'] as const)
    .map(key => report.trend.reduce((sum, point) => sum + Math.round(point[key] * 100), 0) / 100);

  for (const { first, label, amount, fill } of [
    { first: 1, label: end + ' excluding deposits', amount: report.collections, fill: colors.blue },
    { first: 4, label: 'Six-month collections excluding deposits', amount: totals[4], fill: colors.mint },
  ]) {
    const titleCell = merged(workbook, trend, 3, first, first + 2, label, fill, true);
    const amountCell = merged(workbook, trend, 4, first, first + 2, amount, fill, true, 19, colors.teal);
    setCellNumberFormat(workbook, amountCell, currency);
    for (const cell of [titleCell, amountCell]) {
      setCellAlignment(workbook, cell, { horizontal: 'center', vertical: 'center', wrapText: true });
    }
  }
  setRowHeight(trend, 4, 34);
  tableHeader(workbook, trend, 5, [
    'Month', ...categories.map(category => category.heading), 'Collections excluding security deposits (PHP)',
  ]);
  setRowHeight(trend, 5, 44);

  function writeRow(row: number, label: string, amounts: number[], selected = false, total = false): void {
    [label, ...amounts].forEach((value, index) => {
      const cell = setCell(trend, row, index + 1, value);
      const fill = total ? colors.teal : selected || index === 5 ? colors.mint : row % 2 ? 'FFF7FAF9' : colors.white;
      paint(workbook, cell, fill, total || selected || index === 5, 11, total ? colors.white : colors.ink);
      if (index > 0) {
        setCellNumberFormat(workbook, cell, currency);
        setCellAlignment(workbook, cell, { horizontal: 'right', vertical: 'center' });
      }
    });
    setRowHeight(trend, row, 25);
  }

  for (const [index, point] of report.trend.entries()) {
    writeRow(firstMonthRow + index, point.label, [...categories.map(category => point[category.key]), point.collections],
      point.month === month);
  }
  writeRow(lastMonthRow + 1, 'Six-month total', totals, false, true);
  note(workbook, trend, lastMonthRow + 2, 6,
    'Based on verified payment dates. Excludes security deposits, pending payments, refunded payments and test payments.');

  const chartRow = lastMonthRow + 3;
  const sheetRef = "'" + sheetName + "'!";
  const barChart = makeBarChart({
    barDir: 'col',
    grouping: 'clustered',
    axIds: [1, 2],
    gapWidth: 55,
    series: categories.map((category, idx): BarSeries => ({
      ...makeBarSeries({
        idx,
        tx: { kind: 'literal', value: category.label },
        cat: {
          ref: sheetRef + '$A$' + firstMonthRow + ':$A$' + lastMonthRow,
          cacheKind: 'str',
          cache: report.trend.map(point => point.label),
        },
        val: {
          ref: sheetRef + '$' + category.col + '$' + firstMonthRow + ':$' + category.col + '$' + lastMonthRow,
          cache: report.trend.map(point => point[category.key]),
          formatCode: currency,
        },
      }),
      spPr: { fill: { kind: 'solidFill', color: { base: { kind: 'srgb', value: category.color }, mods: [] } } },
    })),
  });
  // Reserve enough worksheet space to print the full chart and its legend.
  const chartHeightPx = 320;
  const chartRows = 9;
  const chartRowPoints = Math.ceil(chartHeightPx * 72 / 96 / chartRows) + 1;
  for (let offset = 0; offset < chartRows; offset++) {
    setRowHeight(trend, chartRow + offset, chartRowPoints);
  }
  addChartAt(trend, 'A' + chartRow, { space: makeChartSpace({
    title: 'Collections by month',
    legend: {
      position: 'b',
      overlay: false,
      txPr: {
        bodyPr: {},
        paragraphs: [{ runs: [], pPr: { defRPr: { sz: 1200, b: true } } }],
      },
    },
    plotArea: {
      chart: barChart,
      catAx: { axId: 1, crossAx: 2, position: 'b' },
      valAx: { axId: 2, crossAx: 1, position: 'l', majorGridlines: true,
        numFmt: { formatCode: '"₱"#,##0', sourceLinked: false } },
    },
  }) }, { widthPx: 956, heightPx: chartHeightPx });

  setAutoFilter(trend, { ref: 'A5:F' + lastMonthRow, filterColumns: [] });
  setFreezePanes(trend, 'A6');
  const scope = workbook.sheets.length - 1;
  addDefinedName(workbook, { name: '_xlnm.Print_Titles', scope, value: sheetRef + '$1:$5' });
  addDefinedName(workbook, { name: '_xlnm.Print_Area', scope, value: sheetRef + '$A$1:$F$' + (chartRow + chartRows - 1) });
  trend.pageSetup = { ...trend.pageSetup, fitToHeight: 1 };
}

export async function ownerMonthlyCollectionsExcel(
  report: Pick<OwnerReport, 'trend' | 'currentMonth' | 'collections'>,
  month: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const workbook = createWorkbook();
  workbook.properties = { creator: 'KALIrent', title: 'Monthly collection data', subject: monthLabel(month) };
  addCollectionTrend(workbook, report, month);
  return new Uint8Array(await workbookToBytes(workbook));
}

/** An Excel workbook: numeric money cells, no formulas or links from user-supplied names. */
export function buildOwnerWorkbook(
  report: OwnerReport,
  month: string,
  generatedAt = new Date(),
  startSheet: OwnerReportSheet = 'Overview',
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
  function collectionHighlights(sheet: Worksheet, row: number, ranges: [number, number][], size: number): void {
    highlights.forEach(([label, value, background], i) => {
      const [start, end] = ranges[i];
      const title = merged(workbook, sheet, row, start, end, label, background, true, 11, colors.muted);
      const amount = merged(workbook, sheet, row + 1, start, end, value, background, true, size, colors.teal);
      setCellNumberFormat(workbook, amount, currency);
      for (const cell of [title, amount]) {
        setCellAlignment(workbook, cell, { horizontal: 'center', vertical: 'center', wrapText: true });
      }
    });
    setRowHeight(sheet, row, 32);
    setRowHeight(sheet, row + 1, size + 20);
  }
  collectionHighlights(summary, 5, [[1, 2], [3, 4], [5, 6]], 24);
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
    [36, 11, 12, 12, 20, 20, 20, 20, 20, 22],
    'KALIrent | Property performance',
    period + ' verified collections (PHP)  •  Room availability as of ' + report.today + ' (PHT)',
  );
  collectionHighlights(properties, 3, [[1, 4], [5, 7], [8, 10]], 18);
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
  setRowHeight(properties, 5, 48);
  let row = 6;
  function propertyRow(values: (string | number)[], total = false): void {
    values.forEach((value, i) => {
      const cell = setCell(properties, row, i + 1, value);
      const fill = total ? colors.teal : i === 9 ? colors.mint : row % 2 ? 'FFF7FAF9' : colors.white;
      paint(workbook, cell, fill, total || i === 9, 11, total ? colors.white : colors.ink);
      if (i >= 4) setCellNumberFormat(workbook, cell, currency);
      setCellAlignment(workbook, cell, {
        vertical: 'center',
        horizontal: i === 0 ? 'left' : i < 4 ? 'center' : 'right',
        wrapText: true,
      });
    });
    // Excel keeps explicit row heights even when a long property name wraps.
    const lines = String(values[0]).split(/\r?\n/).reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 28)), 0);
    setRowHeight(properties, row, total ? 34 : Math.min(409, Math.max(30, lines * 16 + 8)));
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
  note(workbook, properties, row, 10,
    'Total collections include security deposits. Open and total slots cover monthly rooms only.', colors.mint);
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

  addCollectionTrend(workbook, report, month);
  setActiveSheet(workbook, startSheet);
  workbook.bookViews = [{ activeTab: workbook.activeSheetIndex }];
  return workbook;
}

export async function ownerReportExcel(
  report: OwnerReport,
  month: string,
  generatedAt = new Date(),
  startSheet: OwnerReportSheet = 'Overview',
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = await workbookToBytes(buildOwnerWorkbook(report, month, generatedAt, startSheet));
  return new Uint8Array(bytes);
}
