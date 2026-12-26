import { projectTables, serializeDelimitedText, type ProjectAnalysis } from '@actograph/core';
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
  const title = (k: string) =>
    serviceT('projects.' + (k === 'category' ? 'cat' : k)) + (k === 'duration' ? ' (ms)' : '');
  const workbook = new ExcelJS.Workbook();
  const csv: string[][] = [];
  for (const [key, rows] of Object.entries(tables)) {
    const sheet = workbook.addWorksheet(title(key));
    const keys =
      key === 'chronicles'
        ? [
            'group',
            'chronicle',
            'category',
            'observable',
            'duration',
            'onDuration',
            'onCount',
            'onPercentage',
            'perHour',
          ]
        : ['group', 'category', 'observable', 'n', 'size', 'percentage', 'perHour', 'gap'];
    const header = keys.map(title);
    csv.push([title(key)], header);
    sheet.addRow(header);
    sheet.columns.forEach((column) => (column.width = 24));
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    for (const row of rows) {
      const values = keys.map((k) => (row as Record<string, string | number | null>)[k]);
      if (format === 'xlsx') sheet.addRow(values);
      else
        csv.push(
          values.map((v) =>
            typeof v === 'number'
              ? v.toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 15 })
              : v ?? ''
          )
        );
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
