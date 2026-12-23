import { planRangeEdit, readingsToRanges, type IProtocolItem, type IReading, type RangeEdit } from '@actograph/core';
import { describeRangeAdjustment } from './range-adjustment-text';

const day = (iso: string) => new Date(`${iso}T11:00:00.000Z`);
const t = (key: string, values?: Record<string, unknown>) => (values ? `${key} ${JSON.stringify(values)}` : key);
const items = [{
  id: 'poste', name: 'Poste', type: 'category', action: 'continuous',
  children: ['Rennes', 'CHU de Rennes', 'Nantes'].map((name, index) => ({ id: `o${index}`, name, type: 'observable' })),
}] as unknown as IProtocolItem[];
const readings = [
  { id: 1, type: 'start', name: 'Début', dateTime: day('2005-01-01') },
  { id: 2, type: 'data', name: 'Rennes', dateTime: day('2010-01-01') },
  { id: 3, type: 'data', name: 'CHU de Rennes', dateTime: day('2013-01-01') },
] as unknown as IReading[];
const options = { kind: 'date' as const, timeZone: 'Europe/Paris', durationOrigin: null };

const sentences = (edit: RangeEdit, which: 'adjustment' | 'alternative' = 'adjustment') => {
  const plan = planRangeEdit(readingsToRanges(readings, items), edit);
  if (plan.ok || plan.kind !== 'conflict') throw new Error('conflit attendu');
  const adjustment = which === 'adjustment' ? plan.adjustment : plan.alternative!;
  return describeRangeAdjustment(adjustment, edit, options, t);
};

describe('describeRangeAdjustment', () => {
  it('raccourcir : une phrase par plage touchée, la plage saisie n’est pas décrite', () => {
    expect(sentences({ rangeId: null, categoryId: 'poste', observableName: 'Nantes', start: day('2012-01-01'), end: day('2013-12-31') })).toEqual([
      'rangePanel.adjustEnd {"name":"Rennes","date":"31/12/2011","previous":"31/12/2012"}',
      'rangePanel.adjustStart {"name":"CHU de Rennes","date":"31/12/2013","previous":"01/01/2013"}',
    ]);
  });

  it('couper en deux : les deux morceaux', () => {
    expect(sentences({ rangeId: null, categoryId: 'poste', observableName: 'Nantes', start: day('2011-01-01'), end: day('2011-06-01') })).toEqual([
      expect.stringMatching(/^rangePanel\.adjustSplit .*"name":"Rennes"/),
    ]);
  });
});
