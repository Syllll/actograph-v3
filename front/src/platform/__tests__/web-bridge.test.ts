/** @jest-environment jsdom */
import { saveAs } from 'file-saver';
import type { DesktopApi } from '../desktop-api';
import { installWebBridge } from '../web-bridge';

jest.mock('file-saver', () => ({ saveAs: jest.fn() }));

function readBlob<T extends string | ArrayBuffer>(blob: Blob, binary: boolean): Promise<T> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as T);
    reader.onerror = () => reject(reader.error);
    if (binary) reader.readAsArrayBuffer(blob);
    else reader.readAsText(blob);
  });
}

function choose(file: File, options: Parameters<DesktopApi['showOpenDialog']>[0] = {}) {
  const result = window.api!.showOpenDialog(options);
  const input = document.querySelector('input[type=file]')!;
  Object.defineProperty(input, 'files', { value: [file] });
  input.dispatchEvent(new Event('change'));
  return result;
}

describe('pont web', () => {
  beforeAll(() => {
    // jsdom provides FileReader but does not implement these Blob methods.
    Object.defineProperties(Blob.prototype, {
      text: { configurable: true, writable: true, value: function (this: Blob) { return readBlob<string>(this, false); } },
      arrayBuffer: { configurable: true, writable: true, value: function (this: Blob) { return readBlob<ArrayBuffer>(this, true); } },
    });
    Object.defineProperties(URL, {
      createObjectURL: { configurable: true, writable: true, value: jest.fn() },
      revokeObjectURL: { configurable: true, writable: true, value: jest.fn() },
    });
  });
  beforeEach(() => {
    installWebBridge();
    jest.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => undefined);
  });
  afterEach(() => {
    window.dispatchEvent(new Event('actograph:logout'));
    delete window.api;
    jest.clearAllMocks();
    jest.restoreAllMocks();
  });

  it('refuse les commandes natives et permet de libérer un abonnement', async () => {
    const api = window.api!;
    expect(api.getBackendConnection).toBeUndefined();
    expect(api.getServerStatus).toBeUndefined();
    const listener = jest.fn();
    const unsubscribe = api.on('server-status', listener);
    api.send('server-status', {});
    expect(listener).not.toHaveBeenCalled();
    unsubscribe();
    await expect(api.invoke('ensure-backend')).rejects.toThrow(
      'Unsupported in web: ensure-backend'
    );
  });

  it('ouvre uniquement des URL HTTP(S) absolues sans accès à la fenêtre parente', () => {
    const open = jest.spyOn(window, 'open').mockReturnValue(null);
    const api = window.api!;
    for (const url of ['javascript:alert(1)', 'file:///test', '/relative', '']) {
      api.openExternal(url);
    }
    expect(open).not.toHaveBeenCalled();
    for (const url of ['https://example.org/help', 'http://localhost:3000/']) {
      api.openExternal(url);
      expect(open).toHaveBeenLastCalledWith(url, '_blank', 'noopener');
    }
  });

  it('ouvre le sélecteur au clic et lit une chronique en conservant son nom', async () => {
    const api = window.api!;
    const result = api.showOpenDialog({ filters: [{ name: 'Chroniques', extensions: ['jchronic', 'chronic', '*'] }] });
    expect(HTMLInputElement.prototype.click).toHaveBeenCalledTimes(1);
    const input = document.querySelector<HTMLInputElement>('input[type=file]')!;
    expect(input.accept).toBe('.jchronic,.chronic');
    const data = '{"observation":{"name":"élève"}}';
    const file = new File([data], 'chronique élève.jchronic');
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));
    const [path] = (await result).filePaths!;
    expect(path).toMatch(/^webfile:\/\/[^/]+\/chronique élève\.jchronic$/);
    await expect(api.readFile(path)).resolves.toEqual({ success: true, data });
    await expect(api.getFileStats!(path)).resolves.toEqual({ success: true, size: file.size, isFile: true, exists: true });
    expect(document.querySelector('input')).toBeNull();
  });

  it('retire le sélecteur à l’annulation ou à la déconnexion', async () => {
    const api = window.api!;
    const first = api.showOpenDialog({});
    document.querySelector('input')!.dispatchEvent(new Event('cancel'));
    await expect(first).resolves.toEqual({ canceled: true });
    expect(document.querySelector('input')).toBeNull();
    const second = api.showOpenDialog({});
    window.dispatchEvent(new Event('actograph:logout'));
    await expect(second).resolves.toEqual({ canceled: true });
    expect(document.querySelector('input')).toBeNull();
  });

  it('préserve les données binaires en base64, y compris au-delà d’un bloc', async () => {
    const api = window.api!;
    const bytes = new Uint8Array(49_153).map((_, index) => index % 256);
    new DataView(bytes.buffer).setFloat64(0, 3);
    const { filePaths } = await choose(new File([bytes], 'ancienne.chronic'));
    const result = await api.readFileBinary(filePaths![0]);
    expect(result.success).toBe(true);
    expect(Uint8Array.from(atob(result.data!), (char) => char.charCodeAt(0))).toEqual(bytes);
  });

  it('refuse la lecture d’un chemin inconnu et l’import d’une vidéo renommée', async () => {
    const api = window.api!;
    const options = { filters: [{ name: 'Chroniques', extensions: ['chronic', 'jchronic', 'jproject', '*'] }] };
    await expect(choose(new File(['video'], 'session.mp4', { type: 'video/mp4' }), options)).rejects.toThrow();
    await expect(api.readFile('webfile://unknown/data.csv')).resolves.toMatchObject({ success: false });
    await expect(api.getFileStats!('/ancien/disque/video.mp4')).resolves.toEqual({ success: true, exists: false });
    const video = '\0\0\0\u0018ftypmp42';
    const project = await choose(new File([video], 'renamed.jproject'), options);
    await expect(api.readFileBinary(project.filePaths![0])).resolves.toMatchObject({ success: false });
    const binary = await choose(new File([video], 'renamed.chronic'), options);
    const text = await choose(new File([video], 'renamed.jchronic'), options);
    await expect(api.readFileBinary(binary.filePaths![0])).resolves.toMatchObject({ success: false });
    await expect(api.readFile(text.filePaths![0])).resolves.toMatchObject({ success: false });
  });

  it('prépare le nom de téléchargement et écrit les formats texte et binaire', async () => {
    const api = window.api!;
    await expect(api.showSaveDialog({ defaultPath: 'C:\\exports\\rapport', filters: [{ name: 'Texte', extensions: ['txt'] }] }))
      .resolves.toEqual({ canceled: false, filePath: 'rapport.txt' });
    await expect(api.writeFile('C:\\exports\\rapport.txt', 'Échec')).resolves.toEqual({ success: true });
    await expect(api.writeFile('/exports/graphe.png', 'AP+A', { encoding: 'base64' })).resolves.toEqual({ success: true });
    const [[text, textName], [png, pngName]] = (saveAs as jest.Mock).mock.calls as [Blob, string][];
    expect(textName).toBe('rapport.txt');
    await expect(text.text()).resolves.toBe('Échec');
    expect(pngName).toBe('graphe.png');
    expect(png.type).toBe('image/png');
    expect(Array.from(new Uint8Array(await png.arrayBuffer()))).toEqual([0, 255, 128]);
    await expect(api.writeFile('graphe.png', '%', { encoding: 'base64' })).resolves.toMatchObject({ success: false });
    expect(saveAs).toHaveBeenCalledTimes(2);
  });

  it('passe le File vidéo au lecteur et libère les URL au remplacement et à la déconnexion', async () => {
    jest.mocked(URL.createObjectURL).mockReturnValueOnce('blob:first').mockReturnValueOnce('blob:second');
    const api = window.api!;
    const file = new File(['video'], 'première vidéo.mp4', { type: 'video/mp4' });
    Object.defineProperty(file, 'size', { value: 1_100_000_000 });
    const readBytes = jest.spyOn(file, 'arrayBuffer');
    const readText = jest.spyOn(file, 'text');
    const { filePaths: [first] = [] } = await choose(file, { purpose: 'video' });
    api.setMediaScope!(13, first);
    await expect(api.getFileStats!(first)).resolves.toMatchObject({ exists: true, size: 1_100_000_000 });
    expect(api.resolveMediaUrl!(first)).toBe('blob:first');
    expect(api.resolveMediaUrl!(first)).toBe('blob:first');
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(URL.createObjectURL).toHaveBeenCalledWith(file);
    await expect(api.readFile(first)).resolves.toMatchObject({ success: false });
    await expect(api.readFileBinary(first)).resolves.toMatchObject({ success: false });
    expect(readBytes).not.toHaveBeenCalled();
    expect(readText).not.toHaveBeenCalled();
    const { filePaths: [second] = [] } = await choose(new File(['replacement'], 'seconde.webm'), { purpose: 'video' });
    api.setMediaScope!(13, second);
    expect(api.resolveMediaUrl!(first)).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:first');
    expect(api.resolveMediaUrl!(second)).toBe('blob:second');
    window.dispatchEvent(new Event('actograph:logout'));
    expect(api.resolveMediaUrl!(second)).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:second');
  });
});
