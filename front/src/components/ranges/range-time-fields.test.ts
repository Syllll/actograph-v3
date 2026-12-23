import { expandRangeTimeText } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';
import { useRangeTimeFields } from './use-range-time-fields';

const zone = 'Europe/Paris';

describe('saisies abrégées des champs de plage', () => {
  it('année ou mois seuls : premier jour pour un début, dernier pour une fin (masque compris)', () => {
    expect(expandRangeTimeText('20/08/____', 'start', 'date')).toBe('01/01/2008');
    expect(expandRangeTimeText('2008', 'end', 'date')).toBe('31/12/2008');
    expect(expandRangeTimeText('03/20/14__', 'start', 'date')).toBe('01/03/2014');
    expect(expandRangeTimeText('03/2014', 'end', 'date')).toBe('31/03/2014');
    expect(expandRangeTimeText('02/2024', 'end', 'date')).toBe('29/02/2024');
    expect(expandRangeTimeText('13/2014', 'end', 'date')).toBe('13/2014');
    expect(expandRangeTimeText('01/02/2010', 'start', 'date')).toBe('01/02/2010');
    expect(expandRangeTimeText('2008', 'end', 'calendar')).toBe('31/12/2008 23:59:59');
    expect(expandRangeTimeText('01/02/2010 __:__:__', 'start', 'calendar')).toBe('01/02/2010 00:00:00');
    expect(expandRangeTimeText('00001j 00:00:00', 'start', 'duration')).toBe('00001j 00:00:00');
  });

  it('les champs lisent l’abrégé et le réécrivent en entier', () => {
    const fields = useRangeTimeFields({ timeKind: 'date', timeZone: zone, durationOrigin: null, initial: null });
    fields.fields.startText = '20/08/____';
    fields.fields.endText = '20/12/____';
    expect(fields.timesValid.value).toBe(true);
    expect(fields.start.value?.toISOString()).toBe('2008-01-01T11:00:00.000Z');
    expect(fields.end.value?.toISOString()).toBe('2012-12-31T11:00:00.000Z');
    fields.normalize('start');
    fields.normalize('end');
    expect(fields.fields.startText).toBe('01/01/2008');
    expect(fields.fields.endText).toBe('31/12/2012');
  });
});
