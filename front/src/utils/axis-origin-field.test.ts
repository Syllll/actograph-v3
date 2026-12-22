import { axisOriginFromDisplay, axisOriginToDisplay } from './axis-origin-field';

describe('champ masqué de l’origine d’axe', () => {
  it('affiche la date stockée en JJ/MM/AAAA', () => {
    expect(axisOriginToDisplay('2006-01-15')).toBe('15/01/2006');
    expect(axisOriginToDisplay('2006-01-15T00:00:00.000Z')).toBe('15/01/2006');
    expect(axisOriginToDisplay(null)).toBe('');
  });

  it('lit une saisie complète, attend la fin du masque et refuse une date impossible', () => {
    expect(axisOriginFromDisplay('15/01/2006')).toEqual({ origin: '2006-01-15' });
    expect(axisOriginFromDisplay('15/01/20__')).toEqual({ status: 'incomplete' });
    expect(axisOriginFromDisplay('')).toEqual({ status: 'incomplete' });
    expect(axisOriginFromDisplay('31/02/2006')).toEqual({ status: 'invalid' });
  });
});
