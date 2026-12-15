import { IsPlainObjectConstraint } from './is-plain-object.decorator';

describe('IsPlainObjectConstraint', () => {
  const constraint = new IsPlainObjectConstraint();

  it('accepte un objet plain', () => {
    expect(constraint.validate({ uiScale: 1.2 })).toBe(true);
  });

  it('accepte un objet vide', () => {
    expect(constraint.validate({})).toBe(true);
  });

  it('rejette un tableau', () => {
    expect(constraint.validate([1, 2, 3])).toBe(false);
    expect(constraint.validate([])).toBe(false);
  });

  it('rejette null', () => {
    expect(constraint.validate(null)).toBe(false);
  });

  it('rejette les types primitifs', () => {
    expect(constraint.validate('string')).toBe(false);
    expect(constraint.validate(42)).toBe(false);
    expect(constraint.validate(true)).toBe(false);
    expect(constraint.validate(undefined)).toBe(false);
  });

  it('expose un message par défaut', () => {
    expect(constraint.defaultMessage()).toContain('plain object');
  });
});
