import { catalogue, projectService } from '@services/projects/index.service';
import { PROJECT_FILE_BYTES } from '@actograph/core';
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

it('rejects a project over the limit before reading its contents', async () => {
  const readFileBinary = jest.fn();
  const api = { getFileStats: async () => ({ size: PROJECT_FILE_BYTES + 1 }), readFileBinary };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { api } });
  try {
    await expect(projectService.importFile('large.jproject')).rejects.toThrow('PROJECT_TOO_LARGE');
    expect(readFileBinary).not.toHaveBeenCalled();
  } finally {
    Reflect.deleteProperty(globalThis, 'window');
  }
});
