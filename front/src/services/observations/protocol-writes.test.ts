/** Écritures du protocole en file, lectures dépassées ignorées. */
import { reactive } from 'vue';
import {
  isReservedObservableName, observableNamesOnlyIn, protocolService, ProtocolItemTypeEnum, type ProtocolItem,
} from './protocol.service';
import { useProtocol } from 'src/composables/use-observation/use-protocol';
import type { IObservation } from './interface';

const mockApi = { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() };
jest.mock('src/../lib-improba/boot/axios', () => ({ api: () => mockApi }));
jest.mock('@services/utils/http.utils', () => ({ __esModule: true, default: { apiUrl: () => '' } }));
jest.mock('src/composables/use-window-sync', () => ({
  useWindowSync: () => ({ isOwner: true, isApplyingRemote: () => true, broadcast: jest.fn(), on: jest.fn(), canEdit: () => true }),
}));

/** Réponse que le test donne quand il veut. */
function later<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, ko) => { resolve = ok; reject = ko; });
  return { promise, resolve, reject };
}
const settle = async () => { for (let i = 0; i < 10; i += 1) await Promise.resolve(); };
const rename = (name: string) =>
  protocolService.editItem({ id: 'a', protocolId: 1, name, type: ProtocolItemTypeEnum.Category });

beforeEach(() => jest.clearAllMocks());

it('renommer une ligne pendant que sa grande catégorie s’enregistre : la seconde écriture attend la première', async () => {
  const group = later<{ data: unknown }>();
  mockApi.post.mockReturnValueOnce(group.promise);
  mockApi.patch.mockResolvedValueOnce({ data: 'ligne' });
  const first = protocolService.renameCategoryGroup({ protocolId: 1, from: 'A', to: 'B' });
  const second = rename('Poste');
  await settle();
  expect(mockApi.post).toHaveBeenCalledTimes(1);
  expect(mockApi.patch).not.toHaveBeenCalled();
  group.resolve({ data: 'groupe' });
  await expect(first).resolves.toBe('groupe');
  await expect(second).resolves.toBe('ligne');
});

it('une écriture refusée le dit à son appelant et ne bloque pas les suivantes', async () => {
  mockApi.patch.mockRejectedValueOnce(new Error('refusée')).mockResolvedValueOnce({ data: 'ok' });
  const refused = rename('Un');
  const next = rename('Deux');
  await expect(refused).rejects.toThrow('refusée');
  await expect(next).resolves.toBe('ok');
});

it('une lecture dépassée n’écrase pas une lecture plus récente', async () => {
  const observation = { id: 5 } as IObservation;
  const { methods, sharedState } = useProtocol({ sharedStateFromObservation: reactive({ currentObservation: observation }) });
  const old = later<{ data: unknown }>();
  const answer = (name: string) => ({ data: { id: 1, items: JSON.stringify([{ id: 'a', name, type: 'category' }]) } });
  mockApi.get.mockReturnValueOnce(old.promise).mockResolvedValueOnce(answer('Poste'));
  const slow = methods.loadProtocol(observation);
  await methods.loadProtocol(observation);
  old.resolve(answer('Nouvelle ligne'));
  await slow;
  expect(sharedState.currentProtocol?._items?.[0].name).toBe('Poste');
});

it('refuse un nom d’observable lu comme un commentaire', () => {
  expect(isReservedObservableName('  # Assis')).toBe(true);
  expect(isReservedObservableName('Assis #2')).toBe(false);
});

it('ne rattache à une catégorie que les noms qu’aucune autre ne porte', () => {
  const category = (id: string, names: string[]) => ({
    id, name: id, type: 'category', children: names.map((name) => ({ id: `${id}-${name}`, name, type: 'observable' })),
  });
  const items = [category('poste', ['Cheffe', 'Vide']), category('lieu', ['Lyon', 'Vide'])] as unknown as ProtocolItem[];
  expect(observableNamesOnlyIn(items, 'poste')).toEqual(['Cheffe']);
  expect(observableNamesOnlyIn(items, 'absente')).toEqual([]);
});
