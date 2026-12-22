import {
  buildStateEndObservableName,
  findStateEndCategory,
  renameCategoryGroupInList,
  syncCategoryGroups,
} from '../../utils/observation-graph-meta';

describe('nom de l\'observable de fin', () => {
  it('« Fin · <catégorie> », suffixé en cas de collision', () => {
    expect(buildStateEndObservableName(' Poste ', [])).toBe('Fin · Poste');
    expect(buildStateEndObservableName('Poste', ['Fin · Poste'])).toBe('Fin · Poste (2)');
    expect(buildStateEndObservableName('Poste', ['Fin · Poste', 'Fin · Poste (2)'])).toBe('Fin · Poste (3)');
  });

  it('retrouve la catégorie d\'un relevé de fin', () => {
    const categories = [
      { name: 'Poste', children: [{ name: 'Cheffe' }, { name: 'Fin · Poste', meta: { role: 'stateEnd' } }] },
      { name: 'Lieu', children: [{ name: 'Fin · Poste (homonyme ordinaire)' }] },
    ];
    expect(findStateEndCategory(categories, 'Fin · Poste')?.name).toBe('Poste');
    expect(findStateEndCategory(categories, 'Cheffe')).toBeNull();
    expect(findStateEndCategory(categories, null)).toBeNull();
  });
});

describe('groupes de catégories', () => {
  const categories = [
    { meta: { group: 'Logement' } },
    { meta: {} },
    { meta: { group: 'Emploi' } },
    { meta: { group: 'Logement' } },
  ];

  it('synchronise : groupes vides retirés, nouveaux ajoutés dans l\'ordre du protocole', () => {
    expect(syncCategoryGroups([
      { name: 'Emploi', showTitle: false },
      { name: 'Santé', showTitle: true },
    ], categories)).toEqual([
      { name: 'Emploi', showTitle: false },
      { name: 'Logement', showTitle: true },
    ]);
    expect(syncCategoryGroups(undefined, [{ meta: {} }])).toEqual([]);
  });

  it('renomme en gardant place et titre, fusionne si le nom existe', () => {
    const groups = [{ name: 'Emploi', showTitle: false }, { name: 'Logement', showTitle: true }];
    expect(renameCategoryGroupInList(groups, 'Emploi', 'Travail')).toEqual([
      { name: 'Travail', showTitle: false }, { name: 'Logement', showTitle: true },
    ]);
    expect(renameCategoryGroupInList(groups, 'Emploi', 'Logement')).toEqual([
      { name: 'Logement', showTitle: true },
    ]);
    expect(renameCategoryGroupInList(groups, 'Emploi', ' ')).toEqual(groups);
  });
});
