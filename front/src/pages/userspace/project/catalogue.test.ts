import { catalogue } from '@services/projects/index.service';
import { observationService } from '@services/observations/index.service';
jest.mock('@lib-improba/boot/axios', () => ({}));
jest.mock('@services/observations/index.service', () => ({
  observationService: { findWithPagination: jest.fn() },
}));
it('collects rows beyond the first server page before filtering or paginating', async () => {
  const fetch = observationService.findWithPagination as jest.Mock;
  fetch
    .mockResolvedValueOnce({ results: [{ id: 7 }, { id: 4 }], count: 3 })
    .mockResolvedValueOnce({ results: [{ id: 2 }], count: 3 });
  expect((await catalogue('name', '*abc*')).map((o) => o.id)).toEqual([7, 4, 2]);
  expect(fetch).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 2, order: 'ASC' }), {
    searchString: '*abc*',
  });
});
