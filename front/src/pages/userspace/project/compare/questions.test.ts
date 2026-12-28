import {
  analyzeProject,
  editProject,
  emptyProject,
  projectNameQuestions,
  ProtocolItemActionEnum,
  type ProjectChronicle,
} from '@actograph/core';

const chronicle = (id: number, names: string[]): ProjectChronicle => ({
  id,
  name: String(id),
  parcours: false,
  status: 'ready',
  elapsed: 60000,
  startMs: Date.UTC(2026, 0, id),
  timeZone: 'UTC',
  pauses: [],
  gaps: [],
  totalReadings: 3,
  itemIds: names,
  periods: [[0, 0, 60000, 0]],
  items: [
    {
      id: 'a',
      name: 'Activité',
      action: ProtocolItemActionEnum.Continuous,
      children: names.map((name) => ({ id: name, name })),
    },
  ] as ProjectChronicle['items'],
});
it('asks once about a name that many chronicles use', () => {
  const list = Array.from({ length: 100 }, (_, i) =>
    chronicle(
      i + 1,
      i % 5
        ? ['Lire', 'Vérifier']
        : ['Lire', i % 2 ? 'Contrôler' : 'contrôler ']
    )
  );
  const data = editProject(emptyProject('P'), list, {
    add: list.map((o) => o.id),
  });
  const questions = projectNameQuestions(analyzeProject(data, list));
  expect(questions).toHaveLength(1);
  expect(questions[0].observationIds).toHaveLength(20);
});
