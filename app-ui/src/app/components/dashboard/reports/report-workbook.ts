import { workbookToBytes } from '@office-kit/xlsx/io';
import { createWorkbook } from '@office-kit/xlsx/workbook';
import { setAutoFilter, setCell, setFreezePanes, setRowHeight } from '@office-kit/xlsx/worksheet';
import { setCellNumberFormat } from '@office-kit/xlsx/styles';
import { setup, tableHeader, paint } from '../overview/owner/owner-report-workbook';
import type { Report } from './report-data';

export async function reportWorkbook(report: Report) {
  const book = createWorkbook();
  const stamp = new Date(report.generated).toLocaleString('en-PH', { timeZone: 'Asia/Manila' });
  for (const table of [report.summary, ...report.tables]) {
    const widths = table.headers.map((name, i) =>
      i === 0 ? 34 : name === 'Room' ? 22 : Math.max(18, name.length + 6),
    );
    if (widths.length === 2) {
      widths[0] = 43;
      widths[1] = 36;
    }
    const sheet = setup(
      book,
      table.name,
      widths,
      'KALIrent  |  ' + report.mode + ' · ' + table.name,
      report.scope +
        '  ·  ' +
        (report.mode === 'Occupancy' ? 'Trend for ' + report.dates + '  ·  ' : '') +
        stamp +
        ' PHT\n' +
        table.note,
    );
    sheet.headerFooter = { oddFooter: 'KALIrent | ' + report.mode + ' report &RPage &P of &N' };
    setRowHeight(
      sheet,
      2,
      Math.max(
        82,
        22 *
          Math.ceil(
            (table.note.length + report.scope.length + 90) / (widths.reduce((a, b) => a + b) * 0.8),
          ),
      ),
    );
    tableHeader(book, sheet, 3, table.headers);
    table.rows.forEach((row, i) => {
      const height = Math.max(
        25,
        ...row.map((val, j) =>
          typeof val === 'string' ? 18 * Math.ceil(val.length / (widths[j] * 0.78)) : 0,
        ),
      );
      setRowHeight(sheet, i + 4, height);
      row.forEach((val, j) => {
        const cell = setCell(sheet, i + 4, j + 1, val ?? '—');
        paint(book, cell, i % 2 ? 'FFF0F7F5' : 'FFFFFFFF', j === 0);
        if (typeof val === 'number' && table.money?.includes(j))
          setCellNumberFormat(book, cell, '"₱"#,##0.00');
      });
    });
    setFreezePanes(sheet, 'B4');
    if (table.rows.length && table !== report.summary)
      setAutoFilter(sheet, {
        ref: 'A3:' + String.fromCharCode(64 + widths.length) + (table.rows.length + 3),
        filterColumns: [],
      });
  }
  return new Uint8Array(await workbookToBytes(book));
}
