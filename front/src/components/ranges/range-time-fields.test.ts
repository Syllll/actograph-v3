import { nextTick } from 'vue';
import { expandRangeTimeText, shortTimeFormTyped } from 'src/pages/userspace/observation/_components/readings-side/range-time-text';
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
    fields.leave('start');
    fields.leave('end');
    expect(fields.fields.startText).toBe('01/01/2008');
    expect(fields.fields.endText).toBe('31/12/2012');
  });

  it('reconnaît une année ou un mois qui ne peuvent pas commencer une date', () => {
    expect(shortTimeFormTyped('20/13/____', '20/1_/____', 'date')).toBe('year');
    expect(shortTimeFormTyped('19/87/____ __:__:__', '19/8_/____ __:__:__', 'calendar')).toBe('year');
    expect(shortTimeFormTyped('03/20/____', '03/2_/____', 'date')).toBe('month');
    // Date encore possible, saisie trop courte, durée.
    expect(shortTimeFormTyped('20/08/____', '20/0_/____', 'date')).toBeNull();
    expect(shortTimeFormTyped('20/1_/____', '20/__/____', 'date')).toBeNull();
    expect(shortTimeFormTyped('2013', '201', 'duration')).toBeNull();
    // Jour effacé, ou chiffre ajouté ailleurs qu'à la fin.
    expect(shortTimeFormTyped('20/14/____', '15/03/2014', 'date')).toBeNull();
    expect(shortTimeFormTyped('20/14/____', '01/4_/____', 'date')).toBeNull();
  });

  it('affiche l’année seule jusqu’à ce que le champ soit quitté', async () => {
    const fields = useRangeTimeFields({ timeKind: 'date', timeZone: zone, durationOrigin: null, initial: null });
    const field = () => [fields.startMask.value, fields.startFill.value];
    fields.enter('start');
    expect(field()).toEqual(['##/##/####', '_']);
    fields.fields.startText = '20/1_/____';
    fields.fields.startText = '20/13/____';
    expect(field()).toEqual(['########', false]);
    expect(fields.endFill.value).toBe('_');
    fields.fields.startText = '201';
    expect(field()).toEqual(['########', false]);
    // Finalement une date entière, sans barres.
    fields.fields.startText = '20112013';
    expect(fields.start.value?.toISOString()).toBe('2013-11-20T11:00:00.000Z');
    fields.leave('start');
    await nextTick();
    expect([fields.fields.startText, ...field()]).toEqual(['20/11/2013', '##/##/####', '_']);
  });

  it('n’affiche une erreur qu’une fois la saisie complète ou le champ quitté', () => {
    const start = new Date('2010-01-01T11:00:00.000Z');
    const fields = useRangeTimeFields({ timeKind: 'date', timeZone: zone, durationOrigin: null, initial: { start } });
    fields.enter('end');
    fields.fields.endText = '15/__/____';
    expect(fields.endError.value).toBe(false);
    expect(fields.timesValid.value).toBe(false);
    // « 15/03 » se lit aussi 1503 : pas de « la fin doit suivre le début » en cours de saisie.
    fields.fields.endText = '15/03/____';
    expect(fields.orderError.value).toBe(false);
    expect(fields.timesValid.value).toBe(false);
    fields.fields.endText = '31/02/2014';
    expect(fields.endError.value).toBe(true);
    fields.fields.endText = '15/03/2009';
    expect(fields.orderError.value).toBe(true);
    fields.fields.endText = '15/0_/____';
    fields.leave('end');
    expect(fields.endError.value).toBe(true);
  });
});
