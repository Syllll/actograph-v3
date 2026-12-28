import ExcelJS from 'exceljs';
import { exchangeDocumentToTable, ObservationModeEnum, readAnnotations, ReadingTypeEnum } from '@actograph/core';
import fr from 'src/i18n/fr/graph-annotations';
import { tabularExchangeService } from '@services/observations/tabular-exchange.service';

const mockGet = jest.fn();
jest.mock('src/../lib-improba/boot/axios', () => ({ api: () => ({ get: mockGet }) }));
jest.mock('@services/utils/http.utils', () => ({ __esModule: true, default: { apiUrl: () => '' } }));

const ZERO = Date.parse('1989-02-09T00:00:00.000Z');
const readings = {
  format: 'actograph-tabular' as const, version: 1 as const, kind: 'readings' as const,
  mode: ObservationModeEnum.Chronometer,
  readings: [{ order: 0, type: ReadingTypeEnum.DATA, name: 'Salon', description: null, time: 1000 }],
};
const annotations = {
  state: readAnnotations({
    annotations: {
      items: [
        { id: 'a_2', kind: 'zone', at: ZERO + 5000, to: ZERO + 9000, text: '=Préparation', shape: 'arrow', color: 'orange', hidden: true },
        { id: 'a_1', kind: 'note', at: ZERO + 1500, text: 'Pause', row: { category: 'Lieu', observable: 'Salon' } },
      ],
    },
  }),
  columns: fr.table.columns,
  labels: { kind: fr.table.kinds, show: fr.table.shows, shape: { ...fr.shapes, frame: 'Verbatim' }, color: fr.colors, visible: fr.table.visibles },
};

let written = '';
const read = jest.fn();
beforeEach(() => {
  written = '';
  mockGet.mockResolvedValue({ data: { readings } });
  (global as any).window = {
    api: {
      showSaveDialog: async () => ({ canceled: false, filePath: '/tmp/a.xlsx' }),
      writeFile: async (_path: string, data: string) => { written = data; return { success: true }; },
      showOpenDialog: async () => ({ canceled: false, filePaths: ['/tmp/a.xlsx'] }),
      readFileBinary: read,
    },
  };
});

const load = async () => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(Buffer.from(written, 'base64') as any);
  return workbook;
};
const importWritten = async (chooseSheet: (names: string[]) => Promise<string | null>) => {
  read.mockResolvedValue({ success: true, data: written });
  return tabularExchangeService.read(1, 'readings', ObservationModeEnum.Chronometer, async () => null, chooseSheet);
};

test('le classeur reçoit la feuille « Annotations », instants au format des relevés', async () => {
  await tabularExchangeService.save(1, 'readings', 'xlsx', annotations);
  const sheet = (await load()).getWorksheet('Annotations');
  const rows: unknown[][] = [];
  sheet?.eachRow((row) => rows.push((row.values as unknown[]).slice(1)));
  expect(rows).toEqual([
    ['Instant', 'Fin', 'Sorte', 'Catégorie', 'Observable', 'Texte', 'Affichage', 'Forme', 'Couleur', 'Sur le graphe'],
    ['1500', '', 'Note', 'Lieu', 'Salon', 'Pause', 'Bulle', 'Verbatim', 'Jaune', 'Oui'],
    ['5000', '9000', 'Zone', '', '', '=Préparation', '', 'Flèche', 'Orange', 'Non'],
  ]);
});

test('sans annotation, pas de feuille ; le CSV ne change pas', async () => {
  await tabularExchangeService.save(1, 'readings', 'xlsx', { ...annotations, state: readAnnotations({}) });
  expect((await load()).worksheets.map((sheet) => sheet.name)).toEqual(['readings']);
  await tabularExchangeService.save(1, 'readings', 'csv', annotations);
  expect(written).not.toContain('Pause');
});

test('à l’import, la feuille des annotations est ignorée sans question', async () => {
  await tabularExchangeService.save(1, 'readings', 'xlsx', annotations);
  const chooseSheet = jest.fn(async () => null);
  const result = await importWritten(chooseSheet);
  expect(chooseSheet).not.toHaveBeenCalled();
  expect(result?.document).toEqual(readings);
});

test('la feuille d’une version sans forme ni couleur est ignorée aussi', async () => {
  const workbook = new ExcelJS.Workbook();
  exchangeDocumentToTable(readings).forEach((row, index) => (index ? workbook.worksheets[0] : workbook.addWorksheet('readings')).addRow(row));
  workbook.addWorksheet('Annotations').addRow(['Instant', 'Fin', 'Sorte', 'Catégorie', 'Observable', 'Texte', 'Affichage']);
  written = Buffer.from(await workbook.xlsx.writeBuffer()).toString('base64');
  const chooseSheet = jest.fn(async () => null);
  await importWritten(chooseSheet);
  expect(chooseSheet).not.toHaveBeenCalled();
});

test('une feuille « Annotations » d’un autre contenu reste proposée', async () => {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('readings');
  exchangeDocumentToTable(readings).forEach((row) => sheet.addRow(row));
  workbook.addWorksheet('Annotations').addRow(['name', 'type', 'time_ms']);
  written = Buffer.from(await workbook.xlsx.writeBuffer()).toString('base64');
  const chooseSheet = jest.fn(async () => 'readings');
  await importWritten(chooseSheet);
  expect(chooseSheet).toHaveBeenCalledWith(['readings', 'Annotations']);
});
