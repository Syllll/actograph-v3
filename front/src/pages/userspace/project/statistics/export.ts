import {
  projectTables,
  protectSpreadsheetText,
  serializeDelimitedText,
  type ProjectAnalysis,
} from '@actograph/core';
import { saveFile } from '@services/projects/save';
import { serviceT } from 'src/i18n/service-translate';
import { encode } from '@services/observations/tabular-exchange.service';
import ExcelJS from 'exceljs';
export async function exportStatistics(
  name: string,
  a: ProjectAnalysis,
  format: 'csv' | 'xlsx',
  student: boolean,
  locale: string
) {
  const tables = projectTables(a);
  // A sheet name holds 31 characters at most, so the tables have names of their own.
  const sheetName = (k: string) => serviceT('projects.sheet_' + k);
  const title = (k: string) =>
    serviceT('projects.' + (k === 'category' ? 'cat' : k)) + (k === 'duration' ? ' (ms)' : '');
  const workbook = new ExcelJS.Workbook();
  const csv: string[][] = [];
  const numbers: Record<string, string> = {
    percentage: '0.0',
    onPercentage: '0.0',
    gap: '0.0',
    perHour: '0.00',
    durationClock: '[h]:mm:ss',
    onDurationClock: '[h]:mm:ss',
  };
  const clock = (ms: number) => {
    const s = Math.round(ms / 1000);
    const two = (n: number) => String(n).padStart(2, '0');
    return Math.floor(s / 3600) + ':' + two(Math.floor(s / 60) % 60) + ':' + two(s % 60);
  };
  const left = a.rows.filter((o) => o.status !== 'ready');
  for (const [key, rows] of Object.entries(tables)) {
    const sheet = workbook.addWorksheet(sheetName(key));
    const keys =
      key === 'chronicles'
        ? [
            'group',
            'chronicle',
            'category',
            'observable',
            'duration',
            ...(format === 'xlsx' ? ['durationClock'] : []),
            'onDuration',
            ...(format === 'xlsx' ? ['onDurationClock'] : []),
            'onCount',
            'onPercentage',
            'perHour',
          ]
        : ['group', 'category', 'observable', 'n', 'size', 'percentage', 'perHour', 'gap'];
    const header = keys.map(title);
    csv.push([sheetName(key)], header);
    sheet.addRow(header).font = { bold: true };
    sheet.columns.forEach((column) => (column.width = 24));
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    for (const row of rows) {
      const record = row as Record<string, string | number | null>;
      const values = keys.map((k) => {
        const base = k.endsWith('Clock') ? record[k.replace('Clock', '')] : record[k];
        if (!k.endsWith('Clock') || typeof base !== 'number') return record[k] ?? null;
        return format === 'xlsx' ? base / 86400000 : clock(base);
      });
      if (format === 'xlsx') {
        const added = sheet.addRow(values);
        keys.forEach((k, i) => {
          if (numbers[k] && typeof values[i] === 'number') added.getCell(i + 1).numFmt = numbers[k];
        });
      } else
        csv.push(
          values.map((v) =>
            typeof v === 'number'
              ? v.toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 15 })
              : v ?? ''
          )
        );
    }
    if (left.length) {
      const note = [
        serviceT('projects.leftOut'),
        left
          .map((o) => protectSpreadsheetText(o.source.name) + ' (' + serviceT('projects.left_' + o.status) + ')')
          .join('; '),
      ];
      if (format === 'xlsx') sheet.addRow([]), sheet.addRow(note);
      else csv.push(note);
    }
    if (student) {
      const note = [serviceT('licenseUi.studentStatsNotice')];
      sheet.addRow(note);
      csv.push(note);
    }
    csv.push([]);
  }
  await saveFile(
    name,
    format,
    format === 'csv'
      ? serializeDelimitedText(csv)
      : encode(new Uint8Array(await workbook.xlsx.writeBuffer())),
    format === 'xlsx'
  );
}
