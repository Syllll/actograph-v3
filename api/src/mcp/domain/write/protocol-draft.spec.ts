import { getNewItemColor } from '@actograph/core';
import { colorFor, draftProtocol } from './protocol-draft';
import { Problems } from './problems';

describe('protocol draft', () => {
  it('gives the colours the app gives, one element after the other', () => {
    const draft = draftProtocol([], null, new Problems(), []);
    const category = draft.addCategory({ name: 'Lieu', kind: 'state' });
    for (let index = 0; index < 60; index += 1) {
      const { items } = draft;
      expect(colorFor(items).color).toBe(getNewItemColor(items));
      draft.addObservable(category, { name: `Lieu ${index}` });
    }
  });

  it('builds the largest protocol quickly', () => {
    const problems = new Problems();
    const start = Date.now();
    const draft = draftProtocol(
      Array.from({ length: 100 }, (_, index) => ({
        category: `Catégorie ${index}`,
        kind: 'state' as const,
        observables: Array.from(
          { length: 5 },
          (_, rank) => `Observable ${index}.${rank}`,
        ),
      })),
      null,
      problems,
      [],
    );
    problems.throwIfAny();
    expect(draft.observables()).toHaveLength(500);
    expect(Date.now() - start).toBeLessThan(3_000);
  });
});
