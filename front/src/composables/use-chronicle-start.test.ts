/** @jest-environment jsdom */
import { reactive, ref } from 'vue';
import { ReadingTypeEnum, type IReading } from '@services/observations/interface';
import { useChronicleStart } from './use-chronicle-start';
import { useReadings } from './use-observation/use-readings';
import { confirmDialog } from 'src/utils/dialog-promise';

jest.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key: string, params?: object) => key + JSON.stringify(params ?? {}) }) }));
jest.mock('src/utils/dialog-promise', () => ({ confirmDialog: jest.fn() }));
jest.mock('src/composables/use-observation', () => ({ useObservation: () => mockObservation }));
jest.mock('src/pages/userspace/observation/_components/readings-side/ReadingsConfirmDialog.vue', () => ({ name: 'ReadingsConfirmDialog' }));

const confirm = confirmDialog as jest.Mock;
const shared = reactive({ currentObservation: null as Record<string, unknown> | null });
const readings = useReadings({ sharedStateFromObservation: shared } as unknown as Parameters<typeof useReadings>[0]);
const mockObservation = {
  sharedState: shared,
  isChronometerMode: ref(false),
  chronometerMethods: { getT0: () => new Date(0) },
  readings,
};

const reading = (tempId: string, type: ReadingTypeEnum, date: string) =>
  ({ tempId, name: tempId, type, dateTime: new Date(date) }) as IReading;
const setup = (meta: Record<string, unknown>) => {
  shared.currentObservation = { id: 5, name: 'Chronique inventée', mode: 'calendar', meta: { timeZone: 'Europe/Paris', ...meta } };
  readings.sharedState.currentReadings = [
    reading('tôt', ReadingTypeEnum.DATA, '2012-03-01T11:00:00Z'),
    reading('début', ReadingTypeEnum.START, '2026-12-22T08:00:00Z'),
  ];
  return useChronicleStart();
};
const startDate = () => readings.sharedState.currentReadings
  .find((item) => item.type === ReadingTypeEnum.START)?.dateTime.toISOString();

beforeEach(() => confirm.mockReset());

describe('proposition de reculer le début', () => {
  it('recule le début après accord et le place avant le relevé du même instant', async () => {
    confirm.mockResolvedValue(true);
    await setup({ entryMode: 'manual', timeDisplayFormat: 'dateOnly' }).proposeStartMove(new Date('2012-03-01T11:00:00Z'));
    expect(confirm.mock.calls[0][0].componentProps.message).toContain('01/03/2012');
    expect(startDate()).toBe('2012-03-01T11:00:00.000Z');
    expect(readings.sharedState.currentReadings.map((item) => item.tempId)).toEqual(['début', 'tôt']);
  });

  it('ne déplace rien en cas de refus', async () => {
    confirm.mockResolvedValue(false);
    await setup({ entryMode: 'manual' }).proposeStartMove(new Date('2012-03-01T11:00:00Z'));
    expect(startDate()).toBe('2026-12-22T08:00:00.000Z');
  });

  it('ne demande rien hors saisie manuelle ni pour une date après le début', async () => {
    await setup({}).proposeStartMove(new Date('2012-03-01T11:00:00Z'));
    await setup({ entryMode: 'manual' }).proposeStartMove(new Date('2026-12-23T08:00:00Z'));
    expect(confirm).not.toHaveBeenCalled();
    expect(startDate()).toBe('2026-12-22T08:00:00.000Z');
  });

  it('dates seules, même jour : recule sans demander', async () => {
    const { proposeStartMove } = setup({ entryMode: 'manual', timeDisplayFormat: 'dateOnly' });
    readings.sharedState.currentReadings = [
      reading('midi', ReadingTypeEnum.DATA, '2026-12-22T11:00:00Z'),
      reading('début', ReadingTypeEnum.START, '2026-12-22T14:30:00Z'),
    ];
    await proposeStartMove(new Date('2026-12-22T11:00:00Z'));
    expect(confirm).not.toHaveBeenCalled();
    expect(startDate()).toBe('2026-12-22T11:00:00.000Z');
  });

  it('après un import, propose aussi hors saisie manuelle, sauf si rien de nouveau ne précède le début', async () => {
    confirm.mockResolvedValue(true);
    const start = setup({});
    expect(start.countBeforeStart()).toBe(1);
    await start.proposeStartMoveAfterImport(1);
    expect(confirm).not.toHaveBeenCalled();
    await start.proposeStartMoveAfterImport(0);
    expect(confirm.mock.calls[0][0].componentProps.message).toContain('moveStartImported');
    expect(startDate()).toBe('2012-03-01T11:00:00.000Z');
  });

  it('après un import, ne touche pas au début d’un enregistrement au chronomètre', async () => {
    const start = setup({});
    mockObservation.isChronometerMode.value = true;
    await start.proposeStartMoveAfterImport(0);
    mockObservation.isChronometerMode.value = false;
    expect(confirm).not.toHaveBeenCalled();
  });
});

describe('présentation fournie', () => {
  it('pose la question par la présentation donnée, sans dialogue', async () => {
    setup({ entryMode: 'manual', timeDisplayFormat: 'dateOnly' });
    const ask = jest.fn(async () => true);
    await useChronicleStart({ confirm: ask }).proposeStartMove(new Date('2012-03-01T11:00:00Z'));
    expect(confirm).not.toHaveBeenCalled();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({
      okLabel: expect.stringContaining('readingsUi.moveStartOk'),
      cancelLabel: expect.stringContaining('readingsUi.moveStartKeep'),
      destructive: false,
    }));
    expect(startDate()).toBe('2012-03-01T11:00:00.000Z');
  });
});
