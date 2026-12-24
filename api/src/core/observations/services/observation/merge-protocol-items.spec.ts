import { ProtocolItemActionEnum, ProtocolItemTypeEnum } from '@actograph/core';
import { ConflictException } from '@nestjs/common';
import type { ProtocolItem } from '../../entities/protocol.entity';
import { mergeProtocolItems } from './merge-protocol-items';

const category = (
  id: string,
  name: string,
  ...children: ProtocolItem[]
): ProtocolItem => ({
  id,
  name,
  type: ProtocolItemTypeEnum.Category,
  children,
});

const observable = (id: string, name: string): ProtocolItem => ({
  id,
  name,
  type: ProtocolItemTypeEnum.Observable,
});

function childrenOf(item: ProtocolItem): ProtocolItem[] {
  if (!item.children) throw new Error(`Missing children for ${item.name}`);
  return item.children;
}

function captureConflict(
  left: ProtocolItem[],
  right: ProtocolItem[],
): string | object {
  try {
    mergeProtocolItems(left, right);
  } catch (error) {
    if (error instanceof ConflictException) return error.getResponse();
    throw error;
  }
  throw new Error('Expected a merge conflict');
}

it('preserves identical homonymous categories and ordered observables with different IDs', () => {
  const tree = (prefix: string): ProtocolItem[] => [
    {
      ...category(prefix + 'a', 'Posture', observable(prefix + 'c', 'Debout')),
      description: 'Vue générale',
      graphPreferences: { color: '#ffffff', supportCategoryId: prefix + 'b' },
    },
    category(
      prefix + 'b',
      'Posture',
      {
        ...observable(prefix + 'd', 'Assis'),
        meta: { position: { x: 12 } },
        order: 4,
      },
      observable(prefix + 'e', 'Couché'),
    ),
  ];
  const left = tree('left-');
  const right = tree('right-');
  const merged = mergeProtocolItems(left, right).items;

  expect(merged).toEqual([
    {
      ...left[0],
      id: expect.any(String),
      graphPreferences: { color: '#ffffff', supportCategoryId: merged[1].id },
      children: [{ ...childrenOf(left[0])[0], id: expect.any(String) }],
    },
    {
      ...left[1],
      id: expect.any(String),
      children: childrenOf(left[1]).map((item) => ({
        ...item,
        id: expect.any(String),
      })),
    },
  ]);
  const mergedIds = merged.flatMap((item) => [
    item.id,
    ...childrenOf(item).map(({ id }) => id),
  ]);
  expect(new Set(mergedIds).size).toBe(5);
  expect(
    mergedIds.some((id) => id.startsWith('left-') || id.startsWith('right-')),
  ).toBe(false);
  expect(left).toEqual(tree('left-'));
  expect(right).toEqual(tree('right-'));
  expect(childrenOf(merged[1])[0].meta).not.toBe(childrenOf(left[1])[0].meta);
});

it('preserves the same observable ambiguity within and across categories', () => {
  const tree = (prefix: string) => [
    category(prefix + 'a', 'Posture', observable(prefix + 'c', 'Repos'), {
      ...observable(prefix + 'd', 'Repos'),
      description: 'Une deuxième occurrence importée',
    }),
    category(prefix + 'b', 'Activité', observable(prefix + 'e', 'Repos')),
  ];
  const merged = mergeProtocolItems(tree('left-'), tree('right-')).items;

  expect(
    merged.map((item) => childrenOf(item).map((child) => child.name)),
  ).toEqual([['Repos', 'Repos'], ['Repos']]);
  expect(childrenOf(merged[0])[1].description).toBe(
    'Une deuxième occurrence importée',
  );
});

it('uses the first description and appends distinct names including case variants', () => {
  const left = [
    {
      ...category('left-a', 'Posture', observable('left-b', 'Assis')),
      description: 'Première description',
    },
  ];
  const right = [
    {
      ...category(
        'right-a',
        'Posture',
        observable('right-b', 'Assis'),
        observable('right-c', 'assis'),
      ),
      description: 'Deuxième description',
    },
  ];

  const [merged] = mergeProtocolItems(left, right).items;
  expect(merged.description).toBe(left[0].description);
  expect(childrenOf(merged).map(({ name }) => name)).toEqual([
    'Assis',
    'assis',
  ]);
});

it('remaps a link from an appended category to a category matched with the first source', () => {
  const left = [category('shared', 'Posture')];
  const right = [
    category('right-1', 'Posture'),
    {
      ...category('right-2', 'Activité'),
      graphPreferences: { supportCategoryId: 'right-1' },
    },
  ];

  const [posture, activity] = mergeProtocolItems(left, right).items;
  expect(activity.graphPreferences).toEqual({ supportCategoryId: posture.id });
});

it('keeps reference identity for homonymous siblings with stable IDs when their order differs', () => {
  const left = [category('a', 'Posture'), category('b', 'Posture')];
  const right = [
    left[1],
    left[0],
    {
      ...category('c', 'Activité'),
      graphPreferences: { supportCategoryId: 'b' },
    },
  ];

  const [first, second, activity] = mergeProtocolItems(left, right).items;
  expect(first.id).not.toBe(second.id);
  expect(activity.graphPreferences).toEqual({ supportCategoryId: second.id });
});

it('matches distinct homonymous categories reordered across sources with different IDs', () => {
  const left = [
    {
      ...category('a', 'Posture', observable('a-child', 'Assis')),
      graphPreferences: { supportCategoryId: 'b' },
    },
    category('b', 'Posture', observable('b-child', 'Debout')),
  ];
  const right = [
    category('new-b', 'Posture', observable('new-b-child', 'Debout')),
    {
      ...category('new-a', 'Posture', observable('new-a-child', 'Assis')),
      graphPreferences: { supportCategoryId: 'new-b' },
    },
  ];

  const merged = mergeProtocolItems(left, right).items;
  expect(merged.map((item) => childrenOf(item)[0].name)).toEqual([
    'Assis',
    'Debout',
  ]);
  expect(merged[0].graphPreferences?.supportCategoryId).toBe(merged[1].id);
});

it('gives the merged ID of every source item', () => {
  const { items, leftIds, rightIds } = mergeProtocolItems(
    [
      category('a', 'Posture', observable('a-child', 'Assis')),
      category('b', 'Posture', observable('b-child', 'Debout')),
    ],
    [
      category('x', 'Posture', observable('x-child', 'Debout')),
      category('y', 'Posture', observable('y-child', 'Assis')),
      category('a', 'Activité', observable('z-child', 'Marche')),
    ],
  );
  const [sitting, standing, activity] = items.map((item) => [
    item.id,
    childrenOf(item)[0].id,
  ]);
  expect(Object.fromEntries(leftIds)).toEqual({
    a: sitting[0],
    'a-child': sitting[1],
    b: standing[0],
    'b-child': standing[1],
  });
  expect(Object.fromEntries(rightIds)).toEqual({
    x: standing[0],
    'x-child': standing[1],
    y: sitting[0],
    'y-child': sitting[1],
    a: activity[0],
    'z-child': activity[1],
  });
});

it('preserves both category actions when homonymous categories contain distinct observable names', () => {
  const left = [category('a', 'Posture', observable('b', 'Debout'))];
  const right = [
    {
      ...category('c', 'Posture', observable('d', 'Assis')),
      action: ProtocolItemActionEnum.Discrete,
    },
  ];

  const merged = mergeProtocolItems(left, right).items;
  expect(merged.map((item) => [childrenOf(item)[0].name, item.action])).toEqual(
    [
      ['Debout', undefined],
      ['Assis', ProtocolItemActionEnum.Discrete],
    ],
  );
});

it.each([
  {
    left: [category('a', 'Posture', observable('b', 'Assis'))],
    right: [category('c', 'Activité', observable('d', 'Assis'))],
    categoryNames: ['Posture', 'Activité'],
  },
  {
    left: [
      category(
        'a',
        'Posture',
        observable('b', 'Assis'),
        observable('f', 'Assis'),
      ),
    ],
    right: [category('c', 'Posture', observable('d', 'Assis'))],
    categoryNames: ['Posture'],
  },
  {
    left: [category('a', 'Posture', observable('b', 'Assis'))],
    right: [
      category('c', 'Posture', {
        ...observable('d', 'Assis'),
        action: ProtocolItemActionEnum.Discrete,
      }),
    ],
    categoryNames: ['Posture'],
  },
  {
    left: [category('a', 'Posture', observable('b', 'Assis'))],
    right: [
      {
        ...category('c', 'Posture', observable('d', 'Assis')),
        action: ProtocolItemActionEnum.Discrete,
      },
    ],
    categoryNames: ['Posture'],
  },
])(
  'rejects incompatible reading associations with the observable and its categories',
  ({ left, right, categoryNames }) => {
    expect(captureConflict(left, right)).toMatchObject({
      code: 'MERGE_OBSERVABLE_CONFLICT',
      observableName: 'Assis',
      categoryNames,
      message: expect.stringContaining('Assis'),
    });
  },
);
