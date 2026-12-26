export async function saveFile(name: string, ext: string, data: string, binary = false) {
  if (!window.api) throw new Error();
  const dialog = await window.api.showSaveDialog({
    defaultPath: name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').slice(0, 100) + '.' + ext,
    filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
  });
  if (dialog.canceled || !dialog.filePath) return false;
  const result = await window.api.writeFile(dialog.filePath, data, {
    encoding: binary ? 'base64' : 'utf8',
  });
  if (!result.success) throw new Error(result.error);
  return true;
}
