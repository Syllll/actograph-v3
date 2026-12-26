import { projectService } from '@services/projects/index.service';
jest.mock('@lib-improba/boot/axios', () => ({}));
jest.mock('@services/observations/index.service', () => ({ observationService: {} }));
jest.mock('src/platform/runtime', () => ({ isWeb: true }));

const MIB = 1024 * 1024;
function desktopWith(size: number) {
  const readFileBinary = jest.fn();
  const api = { getFileStats: async () => ({ size }), readFileBinary };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { api } });
  return readFileBinary;
}
afterEach(() => Reflect.deleteProperty(globalThis, 'window'));

it('refuses on the web a project file above 25 MiB, before reading it', async () => {
  const read = desktopWith(25 * MIB + 1);
  await expect(projectService.importFile('p.jproject')).rejects.toThrow('PROJECT_TOO_LARGE');
  expect(read).not.toHaveBeenCalled();
});

it('lets a file of 25 MiB through to the reading step on the web', async () => {
  const read = desktopWith(25 * MIB);
  read.mockResolvedValue({ success: false });
  await expect(projectService.importFile('p.jproject')).rejects.toThrow('PROJECT_FILE_INVALID');
  expect(read).toHaveBeenCalled();
});
