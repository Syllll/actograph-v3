import {
  bindProjectFile,
  editProject,
  emptyProject,
  IProtocolItem,
  prepareProjectChronicle,
  projectGraphScale,
  ProjectData,
  ProtocolItemTypeEnum as T,
  readProjectFile,
  writeProjectFile,
} from '../index';

const date = '2026-01-01T00:00:00Z';
const names = ['Lire', 'Écrire'];
const items: IProtocolItem[] = [
  {
    id: 'c',
    name: 'Activité',
    type: T.Category,
    children: names.map((name) => ({ id: name, name, type: T.Observable })),
  },
];
const sources = [1, 2, 3, 4].map((id) =>
  prepareProjectChronicle({ id, name: 'Journée ' + id, items }, []),
);
const add = sources.map((o) => o.id);
const criteria = [{ id: 'm', name: 'Moment', values: [{ id: 'x', name: 'Avant' }] }];
const project = editProject(emptyProject('Projet'), sources, {
  add,
  criteria,
  assignments: [{ observationId: 1, values: { m: 'x' } }],
  session: { reference: 1, others: [2] },
  separate: [1, 3],
});
const ids = (p: ProjectData) => p.members.map((m) => m.observationId);
const file = (p: ProjectData) => {
  const own = ids(p).map((id) => sources[id - 1]);
  return writeProjectFile(
    p,
    own,
    own.map(({ name }) => ({
      version: '1.0.0',
      exportedAt: date,
      observation: { name, createdAt: date, updatedAt: date },
      protocol: {
        name: 'P',
        items: [
          {
            type: 'category',
            name: 'Activité',
            children: names.map((x) => ({ type: 'observable', name: x })),
          },
        ],
      },
    })),
  );
};

describe('order of the chronicles', () => {
  it('moves the members and nothing else', () => {
    const p = editProject(project, sources, { order: [4, 2, 1, 3] });
    expect(ids(p)).toEqual([4, 2, 1, 3]);
    const { members, ...rest } = p;
    const { members: before, ...same } = project;
    expect(rest).toEqual(same);
    for (const m of members)
      expect(m).toEqual(before.find((x) => x.observationId === m.observationId));
    expect(ids(project)).toEqual(add);
    expect(ids(editProject(p, sources, { name: 'Autre' }))).toEqual([4, 2, 1, 3]);
  });

  it('applies to the members left by the same edit', () => {
    const small = editProject(emptyProject('P'), sources, { add: [1, 2, 3] });
    const p = editProject(small, sources, { add: [4], remove: [2], order: [4, 3, 1] });
    expect(ids(p)).toEqual([4, 3, 1]);
    expect(ids(editProject(small, sources, { add: [4], remove: [2] }))).toEqual([1, 3, 4]);
    // The reference leaves: its session keeps its values, wherever it is placed.
    const left = editProject(project, sources, { remove: [1], order: [3, 4, 2] });
    expect(left.members[2]).toMatchObject({ observationId: 2, secondOf: null, values: { m: 'x' } });
  });

  it('refuses anything but each member once', () => {
    for (const order of [[], [1, 2, 3], [1, 2, 3, 3], [1, 2, 3, 9], [1, 2, 3, 4, 5], ['1'], null])
      expect(() => editProject(project, sources, { order } as never)).toThrow('PROJECT_INVALID');
    expect(() => editProject(project, sources, { remove: [2], order: add })).toThrow(
      'PROJECT_INVALID',
    );
  });

  it('travels in a project file', () => {
    const p = editProject(project, sources, { order: [3, 2, 4, 1] });
    const read = readProjectFile(file(p));
    expect(read.project.members.map((m) => m.name)).toEqual([
      'Journée 3',
      'Journée 2',
      'Journée 4',
      'Journée 1',
    ]);
    const created = read.chronicles.map((c, i) => ({
      ...sources[0],
      id: i + 51,
      name: c.observation.name,
    }));
    const imported = bindProjectFile(read, created);
    expect(ids(imported)).toEqual([51, 52, 53, 54]);
    expect(imported.members.map((m) => m.secondOf)).toEqual([null, 54, null, null]);
  });
});

describe('height of the graphs', () => {
  const display = (scale?: unknown) => ({ ...project.display, scale }) as never;

  it('is kept in the project and its file only when it was chosen', () => {
    expect(projectGraphScale(project.display)).toBe(100);
    expect(JSON.parse(file(project)).project.display).not.toHaveProperty('scale');
    const p = editProject(project, sources, { display: display(45) });
    expect(projectGraphScale(p.display)).toBe(45);
    const read = readProjectFile(file(p));
    expect(read.project.display.scale).toBe(45);
    expect(bindProjectFile(read, sources).display.scale).toBe(45);
    const edit = { display: display(100) };
    const back = editProject(p, sources, edit);
    expect(back.display).toEqual(project.display);
    expect(back.display).not.toHaveProperty('scale');
    expect(edit.display).toHaveProperty('scale', 100);
  });

  it('is a whole number from 30 to 100', () => {
    for (const scale of [29, 101, 45.5, '45', null, NaN])
      expect(() => editProject(project, sources, { display: display(scale) })).toThrow(
        'PROJECT_INVALID',
      );
    expect(editProject(project, sources, { display: display(30) }).display.scale).toBe(30);
  });
});
